// Same-origin proxy from the browser to the agent API, which only listens on
// localhost. A route handler rather than a rewrite, so long event streams pass
// through as they arrive with no proxy timeout, and a closed tab aborts the
// upstream request (the run itself carries on; see backend/api/runs.py).
//
// It is also where sending a message is limited, since this is the only way in:
// per client over a window. A reply to a pending order confirmation is never
// counted or refused, so a decision can't be locked out. Every send takes its hit
// up front and reads the thread alongside; the hit is given back if it was paused.

import { SlidingWindowLimiter } from "@/lib/ratelimit";
import { API_URL } from "@/lib/server";
import type { ThreadView } from "@/lib/types";

// Hop-by-hop, or describing an encoding fetch has already undone.
const DROPPED_HEADERS = ["host", "connection", "content-length", "content-encoding", "transfer-encoding"];

const SEND_PATH = /^threads\/[0-9a-f-]{36}\/messages$/i;
const limiter = new SlidingWindowLimiter(7, 60_000);

function tooMany(detail: string, retryAfter: number) {
    return Response.json({ detail }, { status: 429, headers: { "Retry-After": String(retryAfter) } });
}

// The thread's pending confirmation, null if none, undefined if it can't be read.
// Never rejects.
async function pendingInterrupt(threadId: string, signal?: AbortSignal) {
    try {
        const res = await fetch(`${API_URL}/api/threads/${threadId}`, { signal });
        if (res.ok) return ((await res.json()) as ThreadView).interrupt;
    } catch {
        // Unreadable, like a non-OK response.
    }
    return undefined;
}

async function proxy(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
    const { path } = await params;
    const target = `${API_URL}/api/${path.map(encodeURIComponent).join("/")}${new URL(req.url).search}`;
    const headers = new Headers(req.headers);
    for (const name of DROPPED_HEADERS) headers.delete(name);

    // Fly's proxy sets Fly-Client-IP itself, so a client can't forge it.
    const client = req.headers.get("fly-client-ip") ?? "unknown";
    const send = req.method === "POST" && SEND_PATH.test(path.join("/"));
    let counted = false;
    const refund = () => {
        if (counted) limiter.refund(client);
        counted = false;
    };
    if (send) {
        const pending = pendingInterrupt(path[1], req.signal);
        const retryAfter = limiter.retryAfter(client);
        if (retryAfter) {
            // Only a client already over the limit waits to learn if this is a decision.
            if ((await pending) == null) return tooMany("Too many messages. Try again shortly.", retryAfter);
        } else {
            limiter.record(client);
            counted = true;
            void pending.then((interrupt) => {
                if (interrupt != null) refund();
            });
        }
    }

    let upstream: Response;
    try {
        upstream = await fetch(target, {
            method: req.method,
            headers,
            body: req.method === "GET" || req.method === "HEAD" ? undefined : req.body,
            signal: req.signal,
            redirect: "manual",
            // Required by Node to send a streamed request body.
            duplex: "half",
        } as RequestInit);
    } catch {
        refund();
        return Response.json({ detail: "The agent API is unavailable." }, { status: 502 });
    }
    const responseHeaders = new Headers(upstream.headers);
    for (const name of DROPPED_HEADERS) responseHeaders.delete(name);
    // A send the API rejects (409, 422) spends nothing.
    if (!upstream.ok || !upstream.body) refund();
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export { proxy as GET, proxy as POST };
