"""The agent's HTTP API, served by uvicorn behind the Next.js app (frontend/).

A thread is its checkpoints in Atlas (app/checkpointer.py) plus an owner record
(api/owners.py), so it can be read back after the Fly machine restarts. Creating
a thread just mints an id; its first message records the owner and its first
run writes the first checkpoint.

Every route but health needs the caller's identity (api/auth.py), and a thread
is only visible to its owner (api/owners.py): anyone else gets the same 404 as
for a thread that doesn't exist, so a thread id leaks nothing. A guest's threads
move to their account when they log in (`POST /api/threads/claim`, called by
the Next.js server, which the browser can't reach).
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any
from uuid import UUID, uuid4

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from langchain_core.messages import AIMessage, HumanMessage

from api import auth
from api.auth import Caller
from api.owners import ThreadOwners, thread_owners
from api.runs import RunInProgress, RunManager, thread_config
from api.schemas import (
    ClaimedThreads,
    ClaimThreads,
    MessageView,
    NewThread,
    SendMessage,
    ThreadView,
)
from app.agent import build_graph
from app.checkpointer import mongo_checkpointer
from app.config import settings


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    if not settings.internal_auth_secret:
        raise RuntimeError("INTERNAL_AUTH_SECRET must be set (scripts/start.sh generates one).")
    async with mongo_checkpointer() as saver, thread_owners() as owners:
        app.state.runs = RunManager(build_graph(saver))
        app.state.owners = owners
        yield
        await app.state.runs.shutdown()


app = FastAPI(
    title="Broker Portfolio Agent API",
    lifespan=lifespan,
    # Under /api so they're reachable through the Next.js proxy too.
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    redoc_url=None,
)


def _runs(request: Request) -> RunManager:
    return request.app.state.runs


def _owners(request: Request) -> ThreadOwners:
    return request.app.state.owners


NOT_FOUND: dict[int | str, dict[str, Any]] = {
    404: {"description": "No such thread, or not the caller's"}
}


async def _require_owner(request: Request, thread_id: UUID, caller: str) -> None:
    if await _owners(request).owner(str(thread_id)) != caller:
        raise HTTPException(404, "No such thread")


def _event_stream(events: AsyncIterator[str]) -> StreamingResponse:
    return StreamingResponse(
        events,
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/threads", status_code=201, dependencies=[Depends(auth.caller)])
async def create_thread() -> NewThread:
    return NewThread(thread_id=uuid4())


@app.post("/api/threads/claim", responses={403: {"description": "The caller is not a user"}})
async def claim_threads(body: ClaimThreads, caller: Caller, request: Request) -> ClaimedThreads:
    """Give a guest's threads to the user who just logged in from the same browser."""
    if not caller.startswith("user:"):
        raise HTTPException(403, "Only a logged-in user can claim threads")
    claimed = await _owners(request).transfer(f"guest:{body.guest_id}", caller)
    return ClaimedThreads(claimed=claimed)


@app.get("/api/threads/{thread_id}", responses=NOT_FOUND)
async def read_thread(thread_id: UUID, caller: Caller, request: Request) -> ThreadView:
    await _require_owner(request, thread_id, caller)
    runs = _runs(request)
    # Run status before state: a run finishing between the two reads then shows up
    # in the state, rather than leaving the page with neither the reply nor a run
    # to re-join.
    active = runs.active(str(thread_id)) is not None
    state = await runs.graph.aget_state(thread_config(str(thread_id)))
    if not state.values and not active:
        raise HTTPException(404, "No such thread")

    messages = []
    for m in state.values.get("messages", []):
        if not isinstance(m.content, str):
            continue
        if isinstance(m, HumanMessage):
            messages.append(MessageView(role="user", content=m.content))
        elif isinstance(m, AIMessage) and m.content:
            messages.append(MessageView(role="assistant", content=m.content))
    interrupt = state.interrupts[0].value if state.interrupts else None
    return ThreadView(
        thread_id=thread_id, messages=messages, interrupt=interrupt, active_run=active
    )


@app.post(
    "/api/threads/{thread_id}/messages",
    response_class=StreamingResponse,
    responses={**NOT_FOUND, 409: {"description": "A run is already in progress on this thread"}},
)
async def send_message(thread_id: UUID, body: SendMessage, caller: Caller, request: Request):
    runs, owners = _runs(request), _owners(request)
    if await owners.owner(str(thread_id)) is None:
        # A thread from before owners were recorded has checkpoints but no owner,
        # and must not go to whoever sends to it first.
        state = await runs.graph.aget_state(thread_config(str(thread_id)))
        if state.values:
            raise HTTPException(404, "No such thread")
    if await owners.claim(str(thread_id), caller) != caller:
        raise HTTPException(404, "No such thread")
    try:
        run = await runs.start(str(thread_id), body.text)
    except RunInProgress:
        raise HTTPException(409, "A run is already in progress on this thread") from None
    return _event_stream(run.follow())


@app.get(
    "/api/threads/{thread_id}/stream",
    response_class=StreamingResponse,
    responses={**NOT_FOUND, 204: {"description": "No run in progress"}},
)
async def join_run(thread_id: UUID, caller: Caller, request: Request):
    await _require_owner(request, thread_id, caller)
    run = _runs(request).active(str(thread_id))
    if run is None:
        return Response(status_code=204)
    return _event_stream(run.follow())
