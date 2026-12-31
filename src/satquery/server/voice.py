"""Bounded 16 kHz mono PCM dictation. Never log or store audio."""
import os
import re
import sys
import threading
from importlib.util import find_spec

import numpy as np
from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from .status import ROOT

router = APIRouter(prefix="/api/voice")
TURBO = ROOT / "weights/whisper/large-v3-turbo.pt"
SAMPLES = 16000
MAX_BYTES = SAMPLES * 60 * 2
slot = threading.Lock()


def speech(pcm):
    import webrtcvad
    vad = webrtcvad.Vad(2)
    frame = 480  # 30 ms at 16 kHz
    samples = np.frombuffer(pcm, dtype="<i2")
    audio = samples.astype(np.float32) / 32768
    voiced = []
    for i in range(0, len(samples)-frame+1, frame):
        active = vad.is_speech(pcm[2*i:2*(i+frame)], SAMPLES)
        if active and np.mean(audio[i:i+frame]**2) >= 0.003**2:
            voiced.append(i)
    if len(voiced) < 9:
        return None
    # A steady fan can pass VAD. Require modulation within active frames
    # so padding a constant tone with silence cannot make it count as speech.
    frames = audio[:len(audio)//frame*frame].reshape(-1,frame)
    levels = np.sqrt(np.mean(frames**2, axis=1))[np.asarray(voiced)//frame]
    quiet, loud = np.percentile(levels, [10, 90])
    if loud < 1.45 * quiet:
        return None
    return audio[max(0, voiced[0]-4800):voiced[-1]+frame+4800]


def accepted(segments):
    parts = []
    for s in segments:
        text = s['text'].strip()
        if (not text or s['no_speech_prob'] >= .6 or s['avg_logprob'] < -1
                or s['compression_ratio'] > 2.4):
            continue
        words = re.sub(r"[.,!?]+", "", text.casefold()).split()
        if any(len(words) >= 4*n and any(words[i:i+n]*4 == words[i:i+4*n]
               for i in range(len(words)-4*n+1)) for n in range(1, 6)):
            continue
        if not parts or parts[-1].casefold() != text.casefold():
            parts.append(text)
    return " ".join(parts)


def infer(audio):
    isolated = ROOT / ".cache/voice-cu130"
    if (isolated / "torch").is_dir() and "torch" not in sys.modules:
        sys.path.insert(0, str(isolated))
    import torch
    from satquery.voice_test import _model, release_model
    use_gpu = torch.cuda.is_available() and os.getenv('SATQUERY_VOICE_DEVICE') != 'cpu'
    for device in (['cuda', 'cpu'] if use_gpu else ['cpu']):
        try:
            model = _model(TURBO, TURBO.stat().st_mtime_ns, device)
            result = model.transcribe(audio, fp16=device == 'cuda', temperature=0, verbose=None,
                                      condition_on_previous_text=False, word_timestamps=True,
                                      hallucination_silence_threshold=1.5)
            return {"text": accepted(result["segments"]), "device": device,
                    "language": result.get("language")}
        except RuntimeError:
            if device == 'cpu':
                raise
            model = None
            release_model()


def transcribe(pcm):
    if not slot.acquire(blocking=False):
        raise HTTPException(429, "Dictation is busy. Please try again.")
    try:
        if not find_spec("webrtcvad") or not find_spec("whisper") or not TURBO.is_file():
            raise HTTPException(503, "Install the voice requirements and Whisper Turbo checkpoint.")
        audio = speech(pcm)
        if audio is None:
            return {"text": ""}
        return infer(audio)
    except (ImportError, RuntimeError, OSError, ValueError):
        raise HTTPException(503, "Whisper could not process this recording.") from None
    finally:
        slot.release()


@router.post("/transcribe")
async def upload(request: Request):
    if request.headers.get("content-type") != "application/octet-stream":
        raise HTTPException(415, "Expected 16 kHz mono PCM16.")
    data = bytearray()
    async for chunk in request.stream():
        if len(data)+len(chunk) > MAX_BYTES:
            raise HTTPException(413, "Record up to 60 seconds.")
        data.extend(chunk)
    if not data or len(data) % 2:
        raise HTTPException(422, "Invalid PCM recording.")
    return await run_in_threadpool(transcribe, bytes(data))
