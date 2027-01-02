# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

Run from `frontend/` (pnpm; `packageManager` pins the version).

```bash
pnpm install
pnpm dev                       # next dev; browse http://localhost:3000, not 127.0.0.1 (next dev blocks HMR there)
pnpm build                     # standalone server in .next/standalone (output: "standalone")
pnpm lint                      # eslint . (flat config: ts-eslint, react-hooks, next core-web-vitals)
pnpm typecheck                 # tsc --noEmit (strict; `@/*` maps to the frontend root)
pnpm test                      # vitest run; only app/_lib/**/*.test.ts is included
pnpm vitest run app/_lib/chatStore.test.ts      # one file
pnpm vitest run -t "name fragment"              # one test by name
```

The app needs the agent API at `API_URL` (default `http://127.0.0.1:8000`) for any page that reads a thread; the proxy routes return 502 `{"detail": "The agent API is unavailable."}` without it.

## Architecture

Next.js App Router with React 19, state in Zustand. There is no component test setup: logic worth testing lives in plain `.ts` modules under `app/_lib/` (the only place vitest looks), and components stay thin.

### Rendering model

- `next.config.ts` enables `cacheComponents` (partial prerendering). `/thread/[threadId]`'s static shell (the `(chat)` layout plus `loading.tsx`) is built once; only the thread read streams per request. Anything that reads request-time data (`usePathname`, uncached `fetch`, `params`) must sit under a `<Suspense>` boundary (`loading.tsx` is one; `ResetButton` has its own) or the build fails. Route segment config such as `export const dynamic` is not allowed with `cacheComponents`.
- `app/(chat)/` is a route group shared by `/` and `/thread/[threadId]`. Its `layout.tsx` renders `Header`, `<main>` and `Composer`, so they stay mounted from `loading.tsx` through the page and across navigations. They are not children of `<Chat>`, so they get the chat store through `app/_components/ChatShell.tsx`: `<Chat>` registers its store with `useSetChatStore` on mount, and the layout components read slices with `useChat(selector)`. While no `<Chat>` is mounted (server render, `loading.tsx`, `error.tsx`) `useChat` reads the inert `IDLE` store (`live: false`), so the Composer is disabled and `ResetButton` falls back to the pathname.
- `thread/[threadId]/page.tsx` is a server component: it reads the thread via `app/_lib/server.ts` (`getThread` is `cache()`d so `generateMetadata` and the page share one read) and renders `<Chat initial={thread}>`. A malformed UUID or unknown thread redirects to `/` from inside the stream (`loading.tsx` makes the page stream, so it can't be an HTTP redirect).
- `next.config.ts` also sets `compress: false` (gzip buffers SSE into one chunk) and redirects the old `/?thread_id=` and `/c/:id` links to `/thread/:id`.

### Chat state

`app/_lib/chatStore.ts` creates one Zustand store per `<Chat>` mount (`createStore` from `zustand/vanilla`, built from the server-rendered `initial` thread). It is deliberately not a module global: the server would share it across requests. It holds `items` (the log, a keyed reducer in `items.ts`) and `busy`, and exposes `send`, `answer`, `reset`, `join`.

- A run is played through `streamRun` over `readEvents` (`sse.ts`). The `status` bubble is retitled by `status` events and replaced by the reply as `token` events arrive; a new token `id` (the agent replied again after a tool call) restarts the text in the same bubble. An `interrupt` event drops the bubble for an order ticket (`OrderTicket.tsx`).
- `join(signal)` re-attaches to a run that was active when the page rendered (`initial.active_run`). It is called on mount with an `AbortController`, so StrictMode's double mount is harmless.
- On a new conversation's first send, the store calls `history.replaceState` to `/thread/{id}`; Next keeps its router in sync and nothing remounts.
- `chatStore.test.ts` drives the store with `app/_lib/api` mocked.

`app/_lib/types.ts` mirrors the backend API shapes (`ThreadView`, `RunEvent`, `InterruptValue`). `InterruptValue` is the order-confirmation payload; `OrderTicket` falls back to `message` when the order fields are absent. Change these together with the backend.

### The /api proxy

The browser only talks to same-origin `/api/*`; the agent API listens on localhost. One route handler per endpoint under `app/api/threads/` (sharing `app/_lib/proxy.ts`) forwards exactly the four thread routes and `/api/positions`, streaming the body through. These are route handlers rather than a `rewrite` because rewrites have their own proxy timeout and compression, and a closed tab here aborts the upstream request. Anything else under `/api` is a 404, apart from the two `/api/ivr` routes below.

### Call assistant

A demo phone call with the Lex bot in `../ivr/`. `app/api/ivr/` calls Lex from this server (`_lib/lex.ts`, limits in `_lib/ivrRoute.ts`). In the browser, `_lib/callStore.ts` holds the call's states, with the network and audio passed in so it is testable; `_lib/callAudio.ts` records, converts to the 16 kHz PCM Lex takes, and plays replies. `CallAssistantSlot` renders the header button only when `IVR_BOT_ID` and `IVR_BOT_ALIAS_ID` are set, checked per request.

To run it locally, sign in to the `lex-demo` profile and start with `AWS_PROFILE=lex-demo IVR_BOT_ID=... IVR_BOT_ALIAS_ID=... make dev` (the IDs are the `ivr/` stack's outputs).

- `proxy.ts` (the Next proxy file, not `app/_lib/proxy.ts`) 404s every `/api/threads/:id/...` whose id isn't a UUID. This is a security check, not cosmetics: `..` survives `encodeURIComponent` and `fetch` would collapse it into routes outside the thread ones. `proxyMatcher.test.ts` covers the matcher regex.
- `threads/[threadId]/messages/route.ts` is also the rate limiter (`ratelimit.ts`, an in-process `SlidingWindowLimiter`, 7 messages a minute per `Fly-Client-IP`). Before each send it reads the thread's interrupt: a message while paused on an order confirmation is a decision and is never counted or refused. Any other send is refused with 429 past the limit, otherwise counted, and counted sends the API rejects or can't reach are refunded. State lives in this Node process, which is fine for a single machine and forgotten on restart.

### Markdown

`app/_lib/markdown.tsx` is a hand-rolled renderer for assistant text: paragraphs, inline bold/italic/code, lists and GFM tables (figure columns right-aligned, signed figures colored). It runs during server rendering and in the browser, so keep it pure (string in, React elements out, no `dangerouslySetInnerHTML`) and covered by `markdown.test.ts`. Extend it if the backend's system prompt starts producing other markdown.

## Conventions

- Files use 4-space indentation and double quotes; match the surrounding file.
- Comments explain a non-obvious why (a Next/proxy/streaming quirk, a deliberate trade-off), not what the code does.
