// Server only: talks to the Lex bot in ivr/. Credentials come from the SDK's
// default chain: the Fly machine's OIDC role, or AWS_PROFILE on a laptop.

import { gunzipSync } from "node:zlib";
import {
    LexRuntimeV2Client,
    type Message,
    PutSessionCommand,
    RecognizeUtteranceCommand,
    type SessionState,
} from "@aws-sdk/client-lex-runtime-v2";
import { type CallReply, TEXT_TYPE } from "./ivr";

const REGION = "ca-central-1";
const LOCALE = "en_US";

// Null when this deployment has no bot, which also hides the button.
export function botConfig() {
    const botId = process.env.IVR_BOT_ID;
    const botAliasId = process.env.IVR_BOT_ALIAS_ID;
    return botId && botAliasId ? { botId, botAliasId, localeId: LOCALE } : null;
}

export type BotConfig = NonNullable<ReturnType<typeof botConfig>>;

let client: LexRuntimeV2Client | undefined;
const lex = () => (client ??= new LexRuntimeV2Client({ region: REGION }));

// Lex returns these fields as JSON, gzipped and base64 encoded. PutSession's
// can also be plain JSON.
export function decode<T>(raw: string | undefined): T | undefined {
    if (!raw) return undefined;
    const plain = raw.startsWith("[") || raw.startsWith("{");
    return JSON.parse(plain ? raw : gunzipSync(Buffer.from(raw, "base64")).toString("utf8")) as T;
}

type Output = {
    messages?: string;
    sessionState?: string;
    inputTranscript?: string;
    audioStream?: { transformToByteArray(): Promise<Uint8Array> };
};

export async function toReply(sessionId: string, output: Output): Promise<CallReply> {
    const messages = decode<Message[]>(output.messages) ?? [];
    const state = decode<SessionState>(output.sessionState);
    const audio = await output.audioStream?.transformToByteArray();
    return {
        sessionId,
        transcript: decode<string>(output.inputTranscript) ?? "",
        messages: messages.flatMap((m) => (m.content ? [m.content] : [])),
        choices: messages.flatMap((m) =>
            (m.imageResponseCard?.buttons ?? []).flatMap(({ text, value }) =>
                text && value ? [{ text, value }] : [],
            ),
        ),
        intent: state?.intent?.name ?? null,
        route: state?.sessionAttributes?.route ?? null,
        reason: state?.sessionAttributes?.reason ?? null,
        audio: audio?.length ? Buffer.from(audio).toString("base64") : null,
    };
}

// Lex only speaks first when the client starts the session (see ivr/scripts/chat.ts).
export async function greet(bot: BotConfig, sessionId: string) {
    const output = await lex().send(
        new PutSessionCommand({
            ...bot,
            sessionId,
            responseContentType: "audio/mpeg",
            sessionState: {
                dialogAction: { type: "Delegate" },
                intent: { name: "Welcome", state: "InProgress" },
            },
        }),
    );
    return toReply(sessionId, output);
}

// Speech and typed text go the same way, so both get a spoken reply.
export async function recognize(bot: BotConfig, sessionId: string, contentType: string, input: Uint8Array) {
    const output = await lex().send(
        new RecognizeUtteranceCommand({
            ...bot,
            sessionId,
            requestContentType: contentType,
            responseContentType: "audio/mpeg",
            inputStream: input,
        }),
    );
    const reply = await toReply(sessionId, output);
    // Lex returns no transcript for typed text.
    if (contentType === TEXT_TYPE) reply.transcript = Buffer.from(input).toString("utf8");
    return reply;
}
