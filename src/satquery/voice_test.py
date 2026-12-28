"""Local CPU and CUDA dictation benchmark. Audio and text stay in memory."""
import io
import re
import threading
import time
import unicodedata
import wave
from functools import lru_cache

import numpy as np

PLACES = ("Kerala", "Kochi", "Alappuzha", "Thiruvananthapuram", "Ernakulam",
          "Kozhikode", "Thrissur", "Kottayam", "Aluva", "Kollam", "Palakkad",
          "Wayanad", "Kannur", "Malappuram", "Kasaragod", "Pathanamthitta",
          "Idukki", "Munnar", "Varkala", "Kumarakom")
KERALA_PROMPT = "Places in southern India include " + ", ".join(PLACES) + "."


def place_matches(reference, transcript):
    """Match exact listed names in order, preserving repeated mentions."""
    names = {name.casefold(): name for name in PLACES}

    def extract(text):
        return [names[w] for w in re.findall(r"\w+", text.casefold()) if w in names]

    expected, heard = extract(reference), extract(transcript)
    # Longest common subsequence, so swapped names cannot both earn credit.
    rows = [[0] * (len(heard) + 1)]
    for name in expected:
        row = [0]
        for j, other in enumerate(heard):
            row.append(rows[-1][j] + 1 if name == other else max(row[-1], rows[-1][j+1]))
        rows.append(row)
    i, j = len(expected), len(heard)
    missed, extra = [], []
    while i or j:
        if i and j and expected[i-1] == heard[j-1]:
            i -= 1
            j -= 1
        elif i and (not j or rows[i-1][j] >= rows[i][j-1]):
            i -= 1
            missed.append(expected[i])
        else:
            j -= 1
            extra.append(heard[j])
    return rows[-1][-1], len(expected), missed[::-1], extra[::-1]


def decode(data):
    if len(data) > 2_000_000:
        raise ValueError("Please record at most 60 seconds.")
    with wave.open(io.BytesIO(data)) as wav:
        frames = wav.getnframes()
        if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (16000, 1, 2):
            raise ValueError("Expected 16 kHz mono PCM16 audio.")
        if not 4000 <= frames <= 960000:
            raise ValueError("Record between 0.25 and 60 seconds.")
        raw = wav.readframes(frames)
        if len(raw) != frames * 2:
            raise ValueError("Incomplete recording. Please record again.")
    return np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768


def word_errors(reference, transcript):
    """Word-level Levenshtein distance and reference length."""
    def words(text):
        text = unicodedata.normalize("NFC", text.casefold()).replace("’", "").replace("'", "")
        return "".join(c if c.isalnum() or unicodedata.category(c).startswith("M")
                       else " " for c in text).split()

    ref, hyp = words(reference), words(transcript)
    row = list(range(len(hyp) + 1))
    for i, token in enumerate(ref, 1):
        new = [i]
        for j, actual in enumerate(hyp, 1):
            new.append(min(row[j] + 1, new[-1] + 1, row[j - 1] + (token != actual)))
        row = new
    return row[-1], len(ref)


@lru_cache(maxsize=1)
def _model(path, modified, device):
    import torch
    import whisper
    # Called only on a cache miss under _lock. Release the previous checkpoint
    # before allocating Turbo instead of waiting for LRU eviction after loading.
    _model.cache_clear()
    if torch.cuda.is_initialized():
        torch.cuda.empty_cache()
    model = whisper.load_model(str(path), device="cpu")
    if device == "cuda":
        # Convert on the host to avoid staging full-precision Turbo on a 4 GiB GPU.
        # Whisper's LayerNorm.forward explicitly computes in float32.
        model.half()
        for layer in model.modules():
            if isinstance(layer, torch.nn.LayerNorm):
                layer.float()
        model.to("cuda")
    return model.eval()


_lock = threading.Lock()


def release_model():
    import torch
    with _lock:
        _model.cache_clear()
        if torch.cuda.is_initialized():
            torch.cuda.empty_cache()


def benchmark(audio, path, *, prompt=None, language="en", device="cpu"):
    import psutil

    if device not in ("cuda", "cpu"):
        raise ValueError("Choose CPU or CUDA.")
    gpu = device == "cuda"
    if gpu:
        import torch
        if not torch.cuda.is_available():
            raise RuntimeError("CUDA unavailable. Use the GPU launcher or select CPU.")

    with _lock:
        modified = path.stat().st_mtime_ns
        process = psutil.Process()
        cores = psutil.cpu_count() or 1
        samples = []
        stop = threading.Event()

        def sample():
            cpu = process.cpu_times()
            samples.append((time.perf_counter(), cpu.user + cpu.system,
                            process.memory_info().rss / 2**20))

        def monitor():
            while not stop.wait(0.1):
                sample()

        sample()
        worker = threading.Thread(target=monitor, daemon=True)
        worker.start()
        try:
            hits = _model.cache_info().hits
            start = time.perf_counter()
            model = _model(path, modified, device)
            if gpu:
                torch.cuda.synchronize()
                torch.cuda.reset_peak_memory_stats()
            ready = time.perf_counter()
            result = model.transcribe(audio, language=language, fp16=gpu, temperature=0,
                                      verbose=None, condition_on_previous_text=False,
                                      initial_prompt=prompt, carry_initial_prompt=bool(prompt))
            if gpu:
                torch.cuda.synchronize()
            elapsed = time.perf_counter() - ready
        finally:
            stop.set()
            worker.join()
        sample()

        def usage(a, b):
            return 100 * (b[1] - a[1]) / ((b[0] - a[0]) * cores)

        peak = max((usage(a, b) for a, b in zip(samples, samples[1:])
                    if b[0] - a[0] >= 0.05), default=None)
        return dict(text=result["text"].strip(), language=result["language"], seconds=len(audio) / 16000,
                    device=str(model.device), vram=torch.cuda.max_memory_allocated()/2**20 if gpu else None,
                    cached=_model.cache_info().hits > hits, load=ready - start,
                    inference=elapsed, baseline=samples[0][2], ram=max(s[2] for s in samples),
                    cpu=usage(samples[0], samples[-1]), peak=peak)
