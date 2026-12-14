# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

The repo has two halves, each with its own `CLAUDE.md` that covers its internals (read it when working there). This file covers what spans both: shared commands, the contract between them, the request path, and how they ship together.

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

### Identity and thread ownership

Every call from Next to FastAPI carries `X-Auth`, a 60-second HS256 JWT signed with `INTERNAL_AUTH_SECRET` (`frontend/app/_lib/identity.ts` signs, `backend/api/auth.py` verifies). Its `sub` is `guest:<uuid>` for a browser without an account, from an HttpOnly `guest_id` cookie the route handlers mint, or `user:<id>` once logged in. The proxy overwrites any `X-Auth` the browser sends. Both servers start from the same `make dev` or `scripts/start.sh`, which generate the secret when it is unset, so it needs no Fly secret.

Each thread has an owner record (`backend/api/owners.py`, Atlas `threads`, TTL on `used_at` like the checkpoints) written by its first message. Every thread route answers 404 to anyone but the owner, so the page redirects to `/`, and a thread with checkpoints but no owner (from before owners) is never handed to its first sender. `POST /api/threads/claim` moves a guest's threads to the user who logs in; only the Next server calls it, and `frontend/proxy.ts` 404s it from the browser like any non-UUID id.

### The four thread routes

| Route | Purpose |
| --- | --- |
| `POST /api/threads` | mints a uuid; nothing is stored until the first message |
| `GET /api/threads/{id}` | `ThreadView`: messages, pending interrupt, `active_run`; 404 unless the caller owns it |
| `POST /api/threads/{id}/messages` | records the caller as owner on the first message, starts a run and streams it as SSE; 404 if another owns it, 409 if one is running |
| `GET /api/threads/{id}/stream` | re-join a running run; 204 if none, 404 unless the caller owns it |

The proxy forwards exactly these and 404s everything else under `/api`. Ids are UUIDs: FastAPI 422s malformed ones, and the proxy (`frontend/proxy.ts`) 404s them first as a security check (`..` would otherwise escape the thread routes).

### SSE events

`token {id, text}`, `status {label}`, `interrupt` (payload as-is), `done`, `error`. Schema in `backend/api/schemas.py`, emitted by `backend/api/events.py`, parsed by `frontend/app/_lib/sse.ts` and played by `chatStore.ts`. A new `token` id means the agent replied again after a tool call, so the frontend restarts the text in the same bubble. Every run keeps its full event log, and a re-join replays from event 0, so a page reloaded mid-run gets the whole reply.

### Contracts that must change together

| Contract | Backend | Frontend |
| --- | --- | --- |
| API shapes (`ThreadView`, `RunEvent`) | `api/schemas.py` | `app/_lib/types.ts` |
| Interrupt payload `{"type": "confirm_buy_order", "step": 1\|2, "of": 2, "message", "symbol", "quantity", ...}` | `app/tools.py` (`buy_stock`), also read by `ask()` in `cli/session.py` | `InterruptValue` in `types.ts`, rendered by `OrderTicket.tsx` (falls back to `message` when order fields are missing) |
| Tool status labels | `TOOL_LABELS` in `api/events.py` | shown verbatim in the status bubble |
| Markdown the model may emit | system prompt in `app/agent.py` (asks for GFM tables) | hand-rolled `app/_lib/markdown.tsx` (paragraphs, inline bold/italic/code, lists, tables) |

`backend/tests/test_api.py` drives the whole order-confirmation flow through the API; run it after changing either side of a contract.

### Behaviours that depend on both sides

- **Resume vs new message** is decided by the backend from the thread's pending interrupt, never by the client. The proxy reads the same interrupt to decide whether a send is an order decision.
- **Rate limiting lives only in the proxy** (`messages/route.ts`, 7 messages a minute per `Fly-Client-IP`, in-process). A message sent while paused on an order confirmation is a decision and is never counted or refused. The backend does no limiting.
- **Streaming must not be buffered.** The frontend uses route handlers instead of `rewrites` (rewrites add their own timeout and compression) and sets `compress: false` in `next.config.ts` (gzip held SSE back into one chunk). A closed tab aborts the upstream request, but the backend run keeps going and can be re-joined.
- **Runs and rate-limit state are in-process** on both sides, so the deployment is a single machine.
- **A thread read must see a run or a reply.** `read_thread` checks for an active run before reading state, so a page rendered while a run finishes never ends up with neither.

## Container and deploy

`Dockerfile`, `scripts/start.sh` and `fly.toml` ship both halves as one Fly app (`internal_port = 3000`, a 1GB VM, no volume). A Node stage builds the Next.js standalone server (`output: "standalone"`). The Python image receives only that output plus the `node` binary. `start.sh` runs uvicorn on 127.0.0.1:8000, waits for `/api/health`, then runs `node frontend/server.js` on :3000, and polls both PIDs (not `wait -n`, which macOS's bash 3.2 lacks) so either dying ends the container. It traps TERM/INT because bash as PID 1 otherwise ignores them. Node retitles its process to `next-server (...)`, so match it by port, not `pgrep -f server.js`.

`.dockerignore` excludes tests, evals, notebooks, `cli/`, dev requirements and docs. The embedding model is baked in at build time from the Dockerfile's `EMBEDDING_MODEL`/`EMBEDDING_DTYPE` args; keep the default equal to `backend/app/config.py`'s (details in `backend/CLAUDE.md`). A Fly app that only has the old `GROQ_API_KEY` secret must set `CEREBRAS_API_KEY` (or `LLM_PROVIDER=groq`) before deploying. `MONGODB_URI` is a per-app Fly secret, and Atlas's network access list is `0.0.0.0/0` because Fly has no static egress IP.
