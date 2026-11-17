import { describe, expect, it } from "vitest";
import { SlidingWindowLimiter } from "./ratelimit";

describe("SlidingWindowLimiter", () => {
    it("frees a slot once its oldest hit expires, per key", () => {
        let now = 0;
        const limiter = new SlidingWindowLimiter(2, 60_000, () => now);
        limiter.record("a");
        limiter.record("a");
        now = 20_000;
        expect(limiter.retryAfter("a")).toBe(40);
        expect(limiter.retryAfter("b")).toBe(0);
        now = 61_000;
        expect(limiter.retryAfter("a")).toBe(0);
    });

    it("doesn't count a check, only a record", () => {
        const limiter = new SlidingWindowLimiter(1, 60_000, () => 0);
        expect(limiter.retryAfter("a")).toBe(0);
        expect(limiter.retryAfter("a")).toBe(0);
        limiter.record("a");
        expect(limiter.retryAfter("a")).toBe(60);
    });

    it("gives a slot back on refund, and ignores an unknown key", () => {
        const limiter = new SlidingWindowLimiter(1, 60_000, () => 0);
        limiter.refund("nobody");
        limiter.record("a");
        expect(limiter.retryAfter("a")).toBe(60);
        limiter.refund("a");
        expect(limiter.retryAfter("a")).toBe(0);
    });

    it("lets a client record past the limit, as sends already in flight can", () => {
        const limiter = new SlidingWindowLimiter(1, 60_000, () => 0);
        limiter.record("a");
        limiter.record("a");
        expect(limiter.retryAfter("a")).toBe(60);
    });
});
