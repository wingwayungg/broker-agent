// In-process limits for the /api proxy, the only public entry to the agent API.
// Counted in this Node process, like the runs themselves (backend/api/runs.py):
// fine for the one Fly machine, and a restart forgets the windows.

// Past this many tracked clients, windows with nothing recent are dropped.
const PRUNE_AT = 1024;

export class SlidingWindowLimiter {
    private hits = new Map<string, number[]>();

    constructor(
        private limit: number,
        private windowMs: number,
        private clock = Date.now,
    ) {}

    // 0 if `key` is under the limit, else the seconds until it would be.
    retryAfter(key: string) {
        const now = this.clock();
        const hits = this.hits.get(key);
        if (!hits) return 0;
        this.expire(hits, now);
        return hits.length >= this.limit ? Math.ceil((hits[0] + this.windowMs - now) / 1000) : 0;
    }

    record(key: string) {
        const now = this.clock();
        if (this.hits.size > PRUNE_AT) this.prune(now);
        const hits = this.hits.get(key) ?? [];
        this.hits.set(key, hits);
        this.expire(hits, now);
        hits.push(now);
    }

    // Gives back the latest hit, for a send that turned out not to count.
    refund(key: string) {
        this.hits.get(key)?.pop();
    }

    private expire(hits: number[], now: number) {
        while (hits.length && hits[0] <= now - this.windowMs) hits.shift();
    }

    private prune(now: number) {
        for (const [key, hits] of this.hits) {
            if (!hits.length || hits[hits.length - 1] <= now - this.windowMs) this.hits.delete(key);
        }
    }
}
