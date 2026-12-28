"""Start the local Streamlit voice test using the isolated Windows CUDA wheel."""
import sys
from pathlib import Path


def main():
    root = Path(__file__).resolve().parents[1]
    packages = root / ".cache" / "voice-cu130"
    if not (packages / "torch").is_dir():
        raise SystemExit("Install the optional CUDA wheel as described in README.md.")
    sys.path.insert(0, str(packages))
    from streamlit.web import cli

    sys.argv = ["streamlit", "run", str(root / "app.py"), "--server.address",
                "127.0.0.1", "--server.port", "8501", "--", "--voice-gpu"]
    cli.main()


if __name__ == "__main__":
    main()
