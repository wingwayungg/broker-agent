import { jwtVerify } from "jose";
import { describe, expect, it } from "vitest";
import { guestIdFrom, signIdentity } from "./identity";

const SECRET = "test-internal-auth-secret-of-32b!";

describe("signIdentity", () => {
    it("signs the subject for a minute with HS256", async () => {
        const token = await signIdentity("guest:abc", SECRET);
        const { payload, protectedHeader } = await jwtVerify(token, new TextEncoder().encode(SECRET));
        expect(protectedHeader.alg).toBe("HS256");
        expect(payload.sub).toBe("guest:abc");
        expect(payload.exp! - payload.iat!).toBe(60);
    });

    it("refuses to sign without a secret", async () => {
        await expect(signIdentity("guest:abc", "")).rejects.toThrow("INTERNAL_AUTH_SECRET");
    });
});

describe("guestIdFrom", () => {
    it("accepts an id we minted", () => {
        const id = crypto.randomUUID();
        expect(guestIdFrom(id)).toBe(id);
    });

    it("rejects anything else", () => {
        for (const value of [undefined, "", "user:1", "../x", "6F1C2B8E-5A3D-4C7E-9B0A-1D2E3F4A5B6C"]) {
            expect(guestIdFrom(value)).toBeNull();
        }
    });
});
