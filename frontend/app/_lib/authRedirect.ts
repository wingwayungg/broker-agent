// Where to go after signing in. The value comes from the query string or a form
// field, so only a path on this site is accepted: "//host" and "/\host" are
// protocol-relative, and /login itself would loop.
export function safeCallback(value: unknown): string {
    if (typeof value !== "string" || !/^\/(?![/\\])/.test(value)) return "/";
    if (value === "/login" || value.startsWith("/login?") || value.startsWith("/login/")) return "/";
    return value;
}
