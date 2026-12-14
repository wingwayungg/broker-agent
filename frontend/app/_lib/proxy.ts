// Same-origin proxy from the browser to the agent API, which only listens on
// localhost. Route handlers rather than a rewrite, so long event streams pass
// through as they arrive with no proxy timeout, and a closed tab aborts the
// upstream request (the run itself carries on; see backend/api/runs.py).

import { type AuthHeaders, ensureIdentityHeaders } from "@/app/_lib/identity";
import { API_URL } from "@/app/_lib/server";

// Hop-by-hop, or describing an encoding fetch has already undone.
const DROPPED_HEADERS = ["host", "connection", "content-length", "content-encoding", "transfer-encoding"];

// `path` is the API path below /api, e.g. `/threads/{id}/stream`. Pass `auth`
// when the handler has already made one for this request.
export async function proxy(req: Request, path: string, auth?: AuthHeaders) {
    const headers = new Headers(req.headers);
    for (const name of DROPPED_HEADERS) headers.delete(name);
    // Only ours: one sent by the browser would be a forgery.
    headers.set("X-Auth", (auth ?? (await ensureIdentityHeaders()))["X-Auth"]);
    let upstream: Response;
    try {
        upstream = await fetch(`${API_URL}/api${path}${new URL(req.url).search}`, {
            method: req.method,
            headers,
            body: req.method === "GET" || req.method === "HEAD" ? undefined : req.body,
            signal: req.signal,
            redirect: "manual",
            // Required by Node to send a streamed request body.
            duplex: "half",
        } as RequestInit);
    } catch {
        return Response.json({ detail: "The agent API is unavailable." }, { status: 502 });
    }
    const responseHeaders = new Headers(upstream.headers);
    for (const name of DROPPED_HEADERS) responseHeaders.delete(name);
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export type ThreadParams = { params: Promise<{ threadId: string }> };
