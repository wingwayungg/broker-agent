# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

`ivr/` is a separate Amazon Lex demo (own `CLAUDE.md`, own AWS account) that the web app calls from its "Call assistant" panel. The rest of the repo has two halves, each with its own `CLAUDE.md` that covers its internals (read it when working there). This file covers what spans both: shared commands, the contract between them, the request path, and how they ship together.

- `backend/`: Python. LangGraph agent (`app/`), FastAPI API (`api/`), terminal chat (`cli/`), tests, evals.
- `frontend/`: Next.js app (SSR pages and an `/api` proxy).

## Commands

```bash
source venv/bin/activate               # project venv at the repo root (see .vscode/settings.json)
make dev                               # API on :8000 + web app on http://localhost:3000 (use localhost, not 127.0.0.1: next dev blocks HMR there)
make test                              # pytest (backend/) + vitest (frontend/)
make lint                              # ruff, ruff format --check, pyright, eslint, tsc
fly deploy                             # builds the Dockerfile remotely; app name in fly.toml
```

Per-half commands (single tests, lock regeneration, Atlas-backed tests, evals) are in `backend/CLAUDE.md` and `frontend/CLAUDE.md`. CI (`.github/workflows/ci.yml`) runs `make lint`/`make test`'s steps plus the Next.js build.

The repo-root `.env` is the only env file: the backend finds it by walking up from `backend/app/config.py`, and `langgraph.json` loads `../.env`. The variable list is in `backend/CLAUDE.md`. The frontend only needs `API_URL` (default `http://127.0.0.1:8000`).

## How the halves communicate

```
browser  --/api/*-->  Next.js route handlers (frontend/app/api/threads/)  --HTTP+SSE-->  FastAPI (backend/api/)
         <-- SSE ---                  (same origin, streamed)           <-- SSE -------
```

The browser only ever talks to same-origin `/api/*`. The FastAPI app listens on localhost and is never exposed. Server components also call it directly (`frontend/app/_lib/server.ts`) to render a thread.

### The four thread routes

| Route | Purpose |
| --- | --- |
| `POST /api/threads` | mints a uuid; no record is created, the first run writes the first checkpoint |
| `GET /api/threads/{id}` | `ThreadView`: messages, pending interrupt, `active_run`; 404 with no checkpoint and no run |
| `POST /api/threads/{id}/messages` | starts a run and streams it as SSE; 409 if one is running |
| `GET /api/threads/{id}/stream` | re-join a running run; 204 if none |

`GET /api/positions` is the one other route: it passes through kdb-trade-quality's `/positions` for the live table, which polls it every second (404 without `TRADE_QUALITY_URL`, 502 with no replay). The proxy forwards exactly these and 404s everything else under `/api`. Ids are UUIDs: FastAPI 422s malformed ones, and the proxy (`frontend/proxy.ts`) 404s them first as a security check (`..` would otherwise escape the thread routes).

### The call assistant

`POST /api/ivr/session` and `POST /api/ivr/session/{id}/turn` are the exception to the proxy: Next.js answers them itself by calling the Lex bot in `ivr/` (`frontend/app/_lib/lex.ts`), and FastAPI is not involved. They exist only where `IVR_BOT_ID` and `IVR_BOT_ALIAS_ID` are set, which also shows the header button. The bot's `route` and `reason` session attributes (`ivr/lambda/handler.ts`) drive the panel's transfer notice.

### SSE events

`token {id, text}`, `status {label}`, `live_positions {}`, `interrupt` (payload as-is), `done`, `error`. Schema in `backend/api/schemas.py`, emitted by `backend/api/events.py`, parsed by `frontend/app/_lib/sse.ts` and played by `chatStore.ts`. A new `token` id means the agent replied again after a tool call, so the frontend restarts the text in the same bubble. Every run keeps its full event log, and a re-join replays from event 0, so a page reloaded mid-run gets the whole reply.

### Contracts that must change together

| Contract | Backend | Frontend |
| --- | --- | --- |
| API shapes (`ThreadView`, `RunEvent`) | `api/schemas.py` | `app/_lib/types.ts` |
| Interrupt payload `{"type": "confirm_buy_order", "step": 1\|2, "of": 2, "message", "symbol", "quantity", ...}` | `app/tools.py` (`buy_stock`), also read by `ask()` in `cli/session.py` | `InterruptValue` in `types.ts`, rendered by `OrderTicket.tsx` (falls back to `message` when order fields are missing) |
| Live positions: `get_positions`' artifact, the `live_positions` event and `MessageView.live_positions` | `app/tools.py`, `api/events.py`, `api/main.py` | `chatStore.ts`, `LivePositions.tsx` |
| Tool status labels | `TOOL_LABELS` in `api/events.py` | shown verbatim in the status bubble |
| Markdown the model may emit | system prompt in `app/agent.py` (asks for GFM tables) | hand-rolled `app/_lib/markdown.tsx` (paragraphs, inline bold/italic/code, lists, tables) |

`backend/tests/test_api.py` drives the whole order-confirmation flow through the API; run it after changing either side of a contract.

### Behaviours that depend on both sides

- **Resume vs new message** is decided by the backend from the thread's pending interrupt, never by the client. The proxy reads the same interrupt to decide whether a send is an order decision.
- **Chat rate limiting lives only in the proxy** (`messages/route.ts`, 7 messages a minute per `Fly-Client-IP`, in-process). A message sent while paused on an order confirmation is a decision and is never counted or refused. The backend does no limiting. The `/api/ivr` routes have their own limiter (`ivrRoute.ts`): 20 a minute per client and 500 a day overall, since Lex bills per request.
- **Streaming must not be buffered.** The frontend uses route handlers instead of `rewrites` (rewrites add their own timeout and compression) and sets `compress: false` in `next.config.ts` (gzip held SSE back into one chunk). A closed tab aborts the upstream request, but the backend run keeps going and can be re-joined.
- **Runs and rate-limit state are in-process** on both sides, so the deployment is a single machine.
- **A thread read must see a run or a reply.** `read_thread` checks for an active run before reading state, so a page rendered while a run finishes never ends up with neither.

## Container and deploy

`Dockerfile`, `scripts/start.sh` and `fly.toml` ship both halves as one Fly app (`internal_port = 3000`, a 1GB VM, no volume). A Node stage builds the Next.js standalone server (`output: "standalone"`). The Python image receives only that output plus the `node` binary. `start.sh` runs uvicorn on 127.0.0.1:8000, waits for `/api/health`, then runs `node frontend/server.js` on :3000, and polls both PIDs (not `wait -n`, which macOS's bash 3.2 lacks) so either dying ends the container. It traps TERM/INT because bash as PID 1 otherwise ignores them. Node retitles its process to `next-server (...)`, so match it by port, not `pgrep -f server.js`.

`.dockerignore` excludes tests, evals, notebooks, `cli/`, dev requirements and docs. The embedding model is baked in at build time from the Dockerfile's `EMBEDDING_MODEL`/`EMBEDDING_DTYPE` args; keep the default equal to `backend/app/config.py`'s (details in `backend/CLAUDE.md`). A Fly app that only has the old `GROQ_API_KEY` secret must set `CEREBRAS_API_KEY` (or `LLM_PROVIDER=groq`) before deploying. `MONGODB_URI` is a per-app Fly secret, and Atlas's network access list is `0.0.0.0/0` because Fly has no static egress IP.
