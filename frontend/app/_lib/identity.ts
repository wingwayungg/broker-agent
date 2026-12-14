// Who is calling, as the agent API sees it (backend/api/auth.py): a short-lived
// JWT signed with the secret the two servers share, sent as X-Auth. A browser
// without an account is a guest, known by a random id in an HttpOnly cookie;
// the threads it starts belong to that id.

import { SignJWT } from "jose";
import { cookies } from "next/headers";
import { connection } from "next/server";

export const GUEST_COOKIE = "guest_id";

// We mint these with crypto.randomUUID, so anything else in the cookie is not ours.
const GUEST_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function guestIdFrom(value: string | undefined) {
    return value && GUEST_ID_RE.test(value) ? value : null;
}

export async function signIdentity(sub: string, secret = process.env.INTERNAL_AUTH_SECRET) {
    if (!secret) throw new Error("INTERNAL_AUTH_SECRET is not set");
    return new SignJWT()
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(sub)
        .setIssuedAt()
        .setExpirationTime("60s")
        .sign(new TextEncoder().encode(secret));
}

export type AuthHeaders = { "X-Auth": string };

// For server components, which can't set cookies: a browser with no guest id
// owns no threads, so there is no one to ask on behalf of.
export async function identityHeaders(): Promise<AuthHeaders | null> {
    // Signing reads the clock, which Next refuses while prerendering; a token
    // is only ever for this request.
    await connection();
    const guest = guestIdFrom((await cookies()).get(GUEST_COOKIE)?.value);
    return guest ? { "X-Auth": await signIdentity(`guest:${guest}`) } : null;
}

// For route handlers: a browser without a guest id is given one.
export async function ensureIdentityHeaders(): Promise<AuthHeaders> {
    const store = await cookies();
    let guest = guestIdFrom(store.get(GUEST_COOKIE)?.value);
    if (!guest) {
        guest = crypto.randomUUID();
        store.set(GUEST_COOKIE, guest, {
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
            path: "/",
            maxAge: 400 * 24 * 60 * 60,
        });
    }
    return { "X-Auth": await signIdentity(`guest:${guest}`) };
}
