import { describe, expect, it } from "vitest";
import { safeCallback } from "./authRedirect";

describe("safeCallback", () => {
    it("keeps paths on this site", () => {
        expect(safeCallback("/")).toBe("/");
        expect(safeCallback("/thread/3f2b8c1e-9d4a-4e6b-8a1c-0b7d5e2f9a34")).toBe("/thread/3f2b8c1e-9d4a-4e6b-8a1c-0b7d5e2f9a34");
        expect(safeCallback("/thread/x?a=1")).toBe("/thread/x?a=1");
    });

    it("falls back to home for anything else", () => {
        for (const value of [null, undefined, 3, "", "thread/x", "https://evil.example", "//evil.example", "/\\evil.example"]) {
            expect(safeCallback(value)).toBe("/");
        }
    });

    it("does not send a signed-in visitor back to /login", () => {
        for (const value of ["/login", "/login?callbackUrl=%2F", "/login/x"]) {
            expect(safeCallback(value)).toBe("/");
        }
        expect(safeCallback("/loginx")).toBe("/loginx");
    });
});
