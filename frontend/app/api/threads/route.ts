import { proxy } from "@/lib/proxy";

export const POST = (req: Request) => proxy(req, "/threads");
