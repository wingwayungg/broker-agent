import { getToken } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";

// Two jobs, split by path. The /api route handlers put the thread id into the
// upstream path. `..` survives encodeURIComponent and fetch would collapse it,
// reaching routes outside the thread ones, so only UUIDs get through: the first
// matcher selects every other id. Conversation pages need a session: the second
// sends visitors without one to the full /login page.

export const config = {
    matcher: [
        "/api/threads/:threadId((?![0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}(?:/|$))[^/]+)/:path*",
        "/thread/:path*",
    ],
};

export async function proxy(req: NextRequest) {
    if (req.nextUrl.pathname.startsWith("/api/")) {
        return Response.json({ detail: "Not found." }, { status: 404 });
    }
    if (await getToken({ req })) return NextResponse.next();
    const { pathname, search } = req.nextUrl;
    const login = new URL("/login", req.nextUrl);
    login.searchParams.set("callbackUrl", pathname + search);
    return NextResponse.redirect(login);
}
