import { proxy } from "@/app/_lib/proxy";

export const POST = (req: Request) => proxy(req, "/threads");
