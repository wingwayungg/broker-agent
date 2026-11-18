import { proxy, type ThreadParams } from "@/lib/proxy";

export async function GET(req: Request, { params }: ThreadParams) {
    const { threadId } = await params;
    return proxy(req, `/threads/${encodeURIComponent(threadId)}/stream`);
}
