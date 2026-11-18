// The /api route handlers put the thread id into the upstream path. `..` survives
// encodeURIComponent and fetch would collapse it, reaching routes outside the
// thread ones, so only UUIDs get through: the matcher selects every other id.

export const config = {
    matcher: "/api/threads/:threadId((?![0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}(?:/|$))[^/]+)/:path*",
};

export function proxy() {
    return Response.json({ detail: "Not found." }, { status: 404 });
}
