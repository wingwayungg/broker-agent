import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { describe, expect, it } from "vitest";
import { config } from "../../proxy";

const matches = (url: string) => unstable_doesMiddlewareMatch({ config, url });

describe("proxy matcher", () => {
    const uuid = "3f2b8c1e-9d4a-4e6b-8a1c-0b7d5e2f9a34";

    it("lets thread routes with a UUID through", () => {
        expect(matches("/api/threads")).toBe(false);
        expect(matches(`/api/threads/${uuid}`)).toBe(false);
        expect(matches(`/api/threads/${uuid}/messages`)).toBe(false);
        expect(matches(`/api/threads/${uuid.toUpperCase()}/stream`)).toBe(false);
    });

    it("catches every other id", () => {
        for (const id of ["abc", "..%2Fhealth", `${uuid}x`, `${uuid.slice(1)}`]) {
            expect(matches(`/api/threads/${id}`)).toBe(true);
            expect(matches(`/api/threads/${id}/messages`)).toBe(true);
        }
    });

    it("guards conversation pages but not the home or login pages", () => {
        expect(matches(`/thread/${uuid}`)).toBe(true);
        expect(matches("/")).toBe(false);
        expect(matches("/login")).toBe(false);
        expect(matches("/api/auth/signin")).toBe(false);
    });
});
