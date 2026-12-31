"""Run with uvicorn satquery.server.main:app --app-dir src --host 127.0.0.1."""
from contextlib import asynccontextmanager
import logging
from urllib.parse import urlparse
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from sqlalchemy.exc import SQLAlchemyError
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .status import inspect_local
from . import analysis, chat, history, imagery, voice


@asynccontextmanager
async def lifespan(app):
    try:
        history.migrate()
        history.recover()
        analysis.recover()
    except (OSError, SQLAlchemyError):
        logging.warning("Start PostgreSQL and restart the API to enable chat.")
    yield


app = FastAPI(title="SatQuery", docs_url=None, redoc_url=None, lifespan=lifespan)
app.include_router(chat.router)
app.include_router(analysis.router)
app.include_router(imagery.router)
app.include_router(voice.router)


@app.exception_handler(RequestValidationError)
async def invalid_input(request, error):
    if "/analyses" in request.url.path:
        return JSONResponse({"detail": "Invalid analysis parameters or decision."}, 422)
    if request.url.path.endswith("/map") or any("initial_map" in e["loc"] for e in error.errors()):
        return JSONResponse({"detail": "Check map coordinates, shape and the 25 km² area limit."}, 422)
    return JSONResponse({"detail": "Invalid request. Check the message or title length."}, 422)


@app.exception_handler(SQLAlchemyError)
@app.exception_handler(FileNotFoundError)
async def database_failure(request, error):
    return JSONResponse({"detail": "Chat storage unavailable. Check PostgreSQL and restart the API."}, 503)


@app.middleware("http")
async def local_requests(request: Request, call_next):
    origin = request.headers.get("origin")
    if origin and urlparse(origin).hostname not in ("localhost", "127.0.0.1"):
        return JSONResponse({"detail": "Local requests only"}, 403)
    if request.method in ("POST", "PATCH") and request.headers.get("x-satquery") != "local":
        return JSONResponse({"detail": "Missing local client header"}, 403)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response

app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/status")
def status():
    return inspect_local()
