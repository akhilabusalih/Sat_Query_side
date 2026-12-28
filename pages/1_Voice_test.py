"""Standalone Streamlit test page for local dictation."""
import sys
import wave
from pathlib import Path

import streamlit as st

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from satquery.voice_test import KERALA_PROMPT, benchmark, decode, place_matches, release_model, word_errors

st.set_page_config(page_title="Voice test · GeoLens", page_icon="🎙️", layout="wide")
st.caption("GEOLENS   /   WHISPER")
st.title("Voice test")
st.write("Record once. Mode A has no hints. Mode B adds Kerala place names to the same model.")
with st.expander("View the fixed Mode B prompt"):
    st.write(KERALA_PROMPT)
    st.caption("Only these 20 names are scored. The reference is never sent to Whisper.")
st.caption("Local only · Up to 60 seconds · No audio or transcript saved to disk")


def reset_results():
    st.session_state.pop("voice_comparisons", None)


def clear():
    reset_results()
    st.session_state.pop("voice_audio", None)
    st.session_state.pop("voice_reference", None)


checkpoints = {"Small.en · English": "small.en", "Base · Multilingual": "base",
               "Turbo · Multilingual": "large-v3-turbo"}
gpu_launch = "--voice-gpu" in sys.argv
model = st.radio("Checkpoint", list(checkpoints), index=2 if gpu_launch else 0,
                 horizontal=True, on_change=reset_results)
gpu = st.radio("Compute device", ["CPU", "NVIDIA GPU"], index=int(gpu_launch),
               horizontal=True, on_change=reset_results) == "NVIDIA GPU"
available = True
if gpu:
    import torch
    available = torch.cuda.is_available()
    if available:
        st.caption(f"{torch.cuda.get_device_name()} · CUDA mixed precision")
    else:
        st.warning("CUDA unavailable. Start the GPU launcher described in README or choose CPU.")
single = st.checkbox("Time one pass only (Mode A)", value=gpu_launch, on_change=reset_results)
checkpoint = checkpoints[model]
multilingual = checkpoint != "small.en"
language = "en"
if multilingual:
    languages = {"Auto detect": None, "English": "en", "Malayalam": "ml", "Tamil": "ta", "Hindi": "hi"}
    language = languages[st.selectbox("Spoken language", list(languages), on_change=reset_results)]
    st.caption("For an accent comparison choose English. For other languages enter a reference "
               "in the same script. Mode B still uses English hints and may bias the result.")
path = ROOT / "weights" / "whisper" / f"{checkpoint}.pt"
if not path.is_file():
    st.error(f"Run python scripts/prepare_whisper.py --model {checkpoint}")
    st.stop()

reference = st.text_area("Reference · edit to match what you actually said",
    "Compare vegetation in Alappuzha and Kochi between 2020 and 2025.",
    max_chars=2000, key="voice_reference")
clip = st.audio_input("Record your voice", key="voice_audio", on_change=reset_results)
results = st.session_state.setdefault("voice_comparisons", [])
left, right = st.columns(2)
label = "Transcribe once" if single else ("Compare again" if results else "Compare A and B")
run = left.button(label, type="primary", disabled=clip is None or not available, width="stretch")
right.button("Clear recording and results", on_click=clear, width="stretch")
if st.button("Unload model from memory"):
    release_model()
    st.success("Model cache cleared. The next run includes loading.")
if run and clip is not None:
    try:
        audio = decode(clip.getvalue())
        options = {"language": language} if multilingual else {}
        if gpu:
            options["device"] = "cuda"
        with st.spinner("Mode A · Transcribing without hints…"):
            plain = benchmark(audio, path, **options)
        pair = (plain,)
        if not single:
            with st.spinner("Mode B · Transcribing with Kerala place names…"):
                pair += (benchmark(audio, path, prompt=KERALA_PROMPT, **options),)
        results.append(pair)
        del results[:-5]
    except ImportError:
        st.error("Install the optional packages with python -m pip install -r requirements-voice.txt")
    except (EOFError, wave.Error):
        st.error("Could not read this recording. Try recording again.")
    except (ValueError, RuntimeError, OSError) as exc:
        st.error(str(exc))

if results:
    st.subheader(f"Same recording · {results[-1][0]['seconds']:.2f} seconds")
    for column, title, current in zip(st.columns(len(results[-1])), ("A · No hints", "B · Kerala hints"), results[-1]):
        with column.container(border=True):
            st.subheader(title)
            st.caption(f"{current.get('device', 'cpu')} · {current['inference']:.3f} s transcription · "
                       f"{current['load'] + current['inference']:.3f} s including load")
            if multilingual:
                st.caption(f"{checkpoint} · {'Detected' if language is None else 'Selected'} language · {current['language']}")
            st.text(current["text"] or "No speech detected.")
            errors, count = word_errors(reference, current["text"])
            words = st.container()
            if current.get("language", "en") == "en":
                hits, total, missed, extra = place_matches(reference, current["text"])
                names, words = st.columns(2)
                names.metric("Place names matched", f"{hits}/{total}" if total else "No listed names")
                if count:
                    st.write("**Missed**", ", ".join(missed) or "None")
                    st.write("**Extra**", ", ".join(extra) or "None")
            words.metric("Word error rate", f"{errors/count:.1%}" if count else "No reference")
    st.caption("Place names must match the fixed list in spelling and order, ignoring case. "
               "Check extra names for false insertions. Lower word error rate is better. "
               "Editing the reference updates both scores without rerunning Whisper.")
    st.subheader("Performance")
    st.caption("Auto detection is included in transcription time. Repeat for warm timings. "
               "GPU peak counts PyTorch allocations during inference, including resident weights.")
    st.table([{
        "Run": f"{index}{mode}",
        "Model": "Reused" if r["cached"] else "Loaded",
        "Load (s)": round(r["load"], 3),
        "Speech to text (s)": round(r["inference"], 2),
        "Start MiB": round(r["baseline"]),
        "Peak MiB": round(r["ram"]),
        "GPU MiB": round(r["vram"]) if r.get("vram") else "—",
        "Avg CPU": f"{r['cpu']:.1f}%",
        "Peak CPU": f"{r['peak']:.1f}%" if r["peak"] is not None else "—",
    } for index, pair in enumerate(results, 1) for mode, r in zip("AB", pair)])
    st.caption("RAM and CPU cover the whole Streamlit process during model setup and transcription. "
               "CPU is a share of total logical CPU capacity. Peaks are sampled about every 100 ms. "
               "Clearing the recording keeps the model in memory for reuse.")
