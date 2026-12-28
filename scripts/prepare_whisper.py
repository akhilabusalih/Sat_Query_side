"""Fetch a verified OpenAI Whisper checkpoint with Python 3.11+."""
import argparse
import hashlib
from pathlib import Path
import shutil
import tempfile
import urllib.request

# https://github.com/openai/whisper/blob/main/whisper/__init__.py
CHECKSUMS = {
    "large-v3-turbo": "aff26ae408abcba5fbf8813c21e62b0941638c5f6eebfb145be0c9839262a19a",
    "base": "ed3a0b6b1c0edf879ad9b11b1af5a0e6ab5db9205f891f668f8b0e6c6326e34e",
    "small.en": "f953ad0fd29cacd07d5a9eda5624af0f6bcf2258be67c92b79389873d91e0872",
}


def verify(path, expected):
    with path.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != expected:
            raise SystemExit(f"Checksum mismatch for {path}. Existing weights left untouched.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", choices=CHECKSUMS, default="small.en")
    model = parser.parse_args().model
    expected = CHECKSUMS[model]
    url = f"https://openaipublic.azureedge.net/main/whisper/models/{expected}/{model}.pt"
    target = Path(__file__).resolve().parents[1] / "weights" / "whisper" / f"{model}.pt"
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        verify(target, expected)
    else:
        with tempfile.TemporaryDirectory(dir=target.parent) as folder:
            partial = Path(folder) / target.name
            with urllib.request.urlopen(url, timeout=90) as response, partial.open("wb") as dest:
                shutil.copyfileobj(response, dest)
            verify(partial, expected)
            partial.replace(target)
    print(f"Verified Whisper {model}: {target}")


if __name__ == "__main__":
    main()
