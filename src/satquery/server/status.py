"""Read-only local checks. No model loads, downloads or schema changes."""
import importlib.util
import json
from pathlib import Path
from urllib.error import URLError
from urllib.request import build_opener, ProxyHandler, HTTPRedirectHandler

ROOT = Path(__file__).resolve().parents[3]
MODEL = "qwen3.5:4b"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def ollama_status():
    client = build_opener(ProxyHandler({}), NoRedirect())
    try:
        with client.open("http://127.0.0.1:11434/api/tags", timeout=2) as response:
            data = json.load(response)
    except (URLError, OSError):
        return "unreachable"
    except ValueError:
        return "invalid_response"
    models = data.get("models") if isinstance(data, dict) else None
    if not isinstance(models, list):
        return "invalid_response"
    if any(isinstance(m, dict) and m.get("name") == MODEL for m in models):
        return "listed"
    return "missing"


def database_status():
    key = ROOT / "data/local-db/app.key"
    if not key.is_file():
        return "not_configured"
    try:
        import psycopg
    except ImportError:
        return "driver_missing"
    try:
        with psycopg.connect(host="127.0.0.1", port=55432, dbname="satquery",
                             user="satquery", password=key.read_text("ascii").strip(),
                             connect_timeout=2) as connection:
            connection.execute("SELECT 1")
        return "connected"
    except (OSError, psycopg.Error):
        return "unreachable"


def inspect_local():
    packages = ("fastapi", "uvicorn", "httpx", "pydantic", "sqlalchemy", "alembic", "psycopg")
    return {
        "model": MODEL,
        "ollama": ollama_status(),
        "whisper_package": importlib.util.find_spec("whisper") is not None,
        "turbo_file": (ROOT / "weights/whisper/large-v3-turbo.pt").is_file(),
        "cuda_wheel_folder": (ROOT / ".cache/voice-cu130/torch").is_dir(),
        "missing_packages": [p for p in packages if importlib.util.find_spec(p) is None],
        "database": database_status(),
    }


if __name__ == "__main__":
    print(json.dumps(inspect_local(), indent=2))
