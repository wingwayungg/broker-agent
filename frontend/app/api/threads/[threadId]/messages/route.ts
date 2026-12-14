// Sending a message is where the rate limit lives, since this is the only way in:
// per client over a window. A reply to a pending order confirmation is never
// counted or refused, so a decision can't be locked out. Every send takes its hit
// up front and reads the thread alongside; the hit is given back if it was paused.

import { type AuthHeaders, ensureIdentityHeaders } from "@/app/_lib/identity";
import { proxy, type ThreadParams } from "@/app/_lib/proxy";
import { SlidingWindowLimiter } from "@/app/_lib/ratelimit";
import { API_URL } from "@/app/_lib/server";
import type { ThreadView } from "@/app/_lib/types";

const limiter = new SlidingWindowLimiter(7, 60_000);

function tooMany(detail: string, retryAfter: number) {
    return Response.json({ detail }, { status: 429, headers: { "Retry-After": String(retryAfter) } });
}

// The thread's pending confirmation, null if none, undefined if it can't be read.
// Never rejects.
async function pendingInterrupt(threadId: string, auth: AuthHeaders, signal?: AbortSignal) {
    try {
        const res = await fetch(`${API_URL}/api/threads/${threadId}`, { headers: auth, signal });
        if (res.ok) return ((await res.json()) as ThreadView).interrupt;
    } catch {
        // Unreadable, like a non-OK response.
    }
    return undefined;
}

export async function POST(req: Request, { params }: ThreadParams) {
    const threadId = encodeURIComponent((await params).threadId);
    const auth = await ensureIdentityHeaders();

    // Fly's proxy sets Fly-Client-IP itself, so a client can't forge it.
    const client = req.headers.get("fly-client-ip") ?? "unknown";
    let counted = false;
    const refund = () => {
        if (counted) limiter.refund(client);
        counted = false;
    };
    const pending = pendingInterrupt(threadId, auth, req.signal);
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

    const res = await proxy(req, `/threads/${threadId}/messages`, auth);
    // A send the API rejects (409, 422) or can't reach spends nothing.
    if (!res.ok || !res.body) refund();
    return res;
}
