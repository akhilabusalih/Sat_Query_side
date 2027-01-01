"""Single-user streaming chat. Requests are committed before model work starts."""
import asyncio
import json
import os
import time
from uuid import UUID

import anyio
import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from . import history, orchestration
from .status import MODEL
from .geography import MapState, MapUpdate

router = APIRouter(prefix="/api")
active = {}
model_slot = asyncio.Lock()
SYSTEM = ("You are SatQuery, a local chat assistant. Answer concisely. You have no access to "
          "maps, uploads, current imagery, or analysis tools in this chat. Never claim you "
          "ran an analysis or invent observations. Ask for missing details when needed.")


class Change(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    title: str | None = Field(default=None, min_length=1, max_length=100)
    archived: bool | None = None


class Send(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    run: UUID
    new: bool = False
    text: str = Field(default='', max_length=2000)
    retry: UUID | None = None
    initial_map: MapState | None = None


@router.get('/chats')
def chats(q: str = Query('', max_length=200), offset: int = Query(0, ge=0),
          actor=Depends(history.local_actor)):
    return history.listing(actor, q, offset)


@router.get('/chats/{chat}')
def get(chat: UUID, actor=Depends(history.local_actor)):
    return history.read(actor, chat)


@router.patch('/chats/{chat}')
def change(chat: UUID, data: Change, actor=Depends(history.local_actor)):
    history.edit(actor, chat, data.title, data.archived)
    return history.read(actor, chat)


@router.get('/chats/{chat}/map')
def read_map(chat: UUID, actor=Depends(history.local_actor)):
    return history.read_map(actor, chat)


@router.patch('/chats/{chat}/map')
def update_map(chat: UUID, data: MapUpdate, actor=Depends(history.local_actor)):
    return history.save_map(actor, chat, data)


@router.get('/chats/{chat}/areas')
def versions(chat: UUID, before: int = Query(2147483647, gt=0, le=2147483647),
             actor=Depends(history.local_actor)):
    return history.area_versions(actor, chat, before)


@router.get('/runs/{run}/events')
def details(run: UUID, actor=Depends(history.local_actor)):
    return history.events(actor, run)


@router.post('/runs/{run}/cancel')
async def stop(run: UUID, actor=Depends(history.local_actor)):
    task = active.get((actor, run))
    if task and not task.cancelling():
        task.cancel()
    return {"stopping": bool(task)}


def context(body, pairs):
    # Conservative UTF-8 byte budget, reserving space for template and reply.
    history_items = []
    remaining = 1300 - len(body.encode())
    for prompt, reply in pairs:
        remaining -= len(prompt.encode()) + len(reply.encode()) + 32
        if remaining < 0:
            break
        history_items[:0] = [dict(role="user", content=prompt), dict(role="assistant", content=reply)]
    return [dict(role="system", content=SYSTEM), *history_items, dict(role="user", content=body)]


async def tokens(messages, layers):
    payload = dict(model=MODEL, stream=True, think=False, messages=messages, keep_alive="5m",
                   options=dict(num_gpu=layers, num_ctx=2048, num_predict=512))
    async with httpx.AsyncClient(trust_env=False, timeout=90) as client:
        async with client.stream("POST", "http://127.0.0.1:11434/api/chat", json=payload) as response:
            response.raise_for_status()
            async for line in response.aiter_lines():
                if not line:
                    continue
                packet = json.loads(line)
                if "error" in packet:
                    raise ValueError("Ollama failed")
                yield packet
                if packet.get("done"):
                    return
            raise ValueError("Incomplete response")


def line(**fields):
    return json.dumps(fields) + "\n"


async def generate(actor, chat, run, messages):
    output = ""
    state = "interrupted"
    started = checkpoint = time.monotonic()
    metrics = {}
    key = (actor, run)
    task = asyncio.current_task()
    active[key] = task
    try:
        yield line(status="Waiting for Qwen")
        async with asyncio.timeout(240), model_slot:
            layers = int(os.getenv("SATQUERY_GPU_LAYERS", "5"))
            for allocation in dict.fromkeys([layers, 0]):
                await asyncio.to_thread(history.record, actor, chat, run, "model_requested",
                                        gpu_layers=allocation, context_messages=len(messages))
                yield line(status="Connecting to Qwen" if allocation else "Starting CPU inference")
                try:
                    async for packet in tokens(messages, allocation):
                        delta = packet.get("message", {}).get("content", "")
                        if delta:
                            if not output:
                                metrics['first_token_ms'] = round(1000*(time.monotonic()-started))
                            output += delta
                            yield line(delta=delta)
                            if time.monotonic()-checkpoint > 2:
                                await asyncio.to_thread(history.save, actor, chat, run, output, "running")
                                checkpoint = time.monotonic()
                        if packet.get("done"):
                            if not output.strip():
                                raise ValueError("Empty response")
                            metrics.update({k: packet[k] for k in ('eval_count','prompt_eval_count',
                                           'eval_duration','load_duration') if k in packet})
                            state = "limited" if packet.get("done_reason") == "length" else "complete"
                    break
                except (httpx.HTTPStatusError, httpx.ReadTimeout, ValueError) as error:
                    if output or not allocation or (isinstance(error, httpx.HTTPStatusError)
                                                    and error.response.status_code < 500):
                        raise
                    await asyncio.to_thread(history.record, actor, chat, run, 'cpu_retry',
                                            reason=type(error).__name__)
    except asyncio.CancelledError:
        state = "cancelled"
    except (httpx.HTTPError, ValueError, TimeoutError, KeyError, TypeError) as error:
        state = "failed"
        metrics["error"] = type(error).__name__
    finally:
        active.pop(key, None)
        with anyio.CancelScope(shield=True):
            await asyncio.to_thread(history.save, actor, chat, run, output, state,
                                    elapsed_ms=round(1000*(time.monotonic()-started)), **metrics)
    yield line(done=state)


@router.post('/chats/{chat}/messages')
async def send(chat: UUID, data: Send, actor=Depends(history.local_actor)):
    try:
        if bool(data.text) == bool(data.retry) or (data.new and data.retry) or '\x00' in data.text:
            raise HTTPException(422, "Provide one message or retry the latest reply.")
        if len(data.text.encode()) > 1300:
            raise HTTPException(422, "Please shorten the message to 1,300 UTF-8 bytes.")
        body, pairs, intent = await asyncio.to_thread(history.start, actor, chat, data.run,
                                              data.text, data.retry, data.new, data.initial_map)
    except HTTPException as exc:
        await asyncio.to_thread(history.rejected, actor, data.run, exc.status_code)
        raise
    if intent and "answer" in intent:
        return StreamingResponse(iter([line(delta=intent["answer"], done="complete")]),
                                 media_type="application/x-ndjson")
    if intent:
        return StreamingResponse(iter([line(ndvi=intent, delta=orchestration.reply(intent), done="complete")]),
                                 media_type="application/x-ndjson")
    return StreamingResponse(generate(actor, chat, data.run, context(body, pairs)),
                             media_type="application/x-ndjson", headers={"Cache-Control":"no-store"})
