"""Run with uvicorn satquery.server.main:app --app-dir src --host 127.0.0.1."""
from fastapi import FastAPI
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .status import inspect_local

app = FastAPI(title="SatQuery", docs_url=None, redoc_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/status")
def status():
    return inspect_local()
