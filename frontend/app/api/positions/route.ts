import { proxy } from "@/app/_lib/proxy";

// Polled every second by the live table, so it is not rate limited.
export function GET(req: Request) {
    return proxy(req, "/positions");
}
