import { AUDIO_TYPE, MAX_AUDIO_BYTES, MAX_TEXT_BYTES, TEXT_TYPE } from "@/app/_lib/ivr";
import { answerCall } from "@/app/_lib/ivrRoute";
import { recognize } from "@/app/_lib/lex";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const refuse = (status: number, detail: string) => Response.json({ detail }, { status });

// The body, or null once it runs past `limit` bytes, without reading the rest.
async function readUpTo(req: Request, limit: number) {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of req.body ?? []) {
        size += chunk.length;
        if (size > limit) return null;
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

// One thing the caller said (PCM audio) or typed.
export async function POST(req: Request, { params }: { params: Promise<{ sessionId: string }> }) {
    const { sessionId } = await params;
    if (!UUID.test(sessionId)) return refuse(404, "Not found.");

    const contentType = req.headers.get("content-type");
    if (contentType !== AUDIO_TYPE && contentType !== TEXT_TYPE) return refuse(415, "Unsupported content type.");
    const input = await readUpTo(req, contentType === AUDIO_TYPE ? MAX_AUDIO_BYTES : MAX_TEXT_BYTES);
    if (!input) return refuse(413, "That was too long.");
    if (!input.length) return refuse(400, "Nothing was sent.");

    return answerCall(req, (bot) => recognize(bot, sessionId, contentType, input));
}
