import { proxy, type ThreadParams } from "@/app/_lib/proxy";

export async function GET(req: Request, { params }: ThreadParams) {
    const { threadId } = await params;
    return proxy(req, `/threads/${encodeURIComponent(threadId)}/stream`);
}
