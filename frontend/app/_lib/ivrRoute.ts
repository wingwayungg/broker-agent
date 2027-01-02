// What both /api/ivr routes do around their Lex call. The site is public and
// every call costs money, so each client and the whole day are capped. Counted
// in this process, like the chat's limiter.

import type { CallReply } from "./ivr";
import { type BotConfig, botConfig } from "./lex";
import { SlidingWindowLimiter } from "./ratelimit";

const perClient = new SlidingWindowLimiter(20, 60_000);
// About $2 a day at $0.004 a spoken turn.
const perDay = new SlidingWindowLimiter(500, 24 * 60 * 60_000);

const refuse = (status: number, detail: string, headers?: HeadersInit) =>
    Response.json({ detail }, { status, headers });

export async function answerCall(req: Request, run: (bot: BotConfig) => Promise<CallReply>) {
    const bot = botConfig();
    if (!bot) return refuse(404, "Not found.");

    // Fly's proxy sets Fly-Client-IP itself, so a client can't forge it.
    const client = req.headers.get("fly-client-ip") ?? "unknown";
    const retryAfter = perClient.retryAfter(client) || perDay.retryAfter("all");
    if (retryAfter) {
        return refuse(429, "The call assistant is busy. Try again later.", { "Retry-After": String(retryAfter) });
    }
    perClient.record(client);
    perDay.record("all");

    try {
        return Response.json(await run(bot));
    } catch (error) {
        console.error("IVR call failed:", error);
        return refuse(502, "The call assistant is unavailable.");
    }
}
