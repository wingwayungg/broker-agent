import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { toPcm16 } from "./ivr";
import { toReply } from "./lex";

const packed = (value: unknown) => gzipSync(JSON.stringify(value)).toString("base64");

describe("toPcm16", () => {
    it("writes clamped 16-bit little-endian samples", () => {
        const bytes = toPcm16(new Float32Array([0, 1, -1, 2]));
        expect([...bytes]).toEqual([0, 0, 0xff, 0x7f, 0, 0x80, 0xff, 0x7f]);
    });
});

describe("toReply", () => {
    it("decodes Lex's gzipped fields", async () => {
        const reply = await toReply("s1", {
            inputTranscript: packed("talk to an advisor"),
            messages: packed([
                { contentType: "PlainText", content: "I'll connect you." },
                {
                    contentType: "ImageResponseCard",
                    imageResponseCard: { title: "What next?", buttons: [{ text: "Apple", value: "how is Apple" }] },
                },
            ]),
            sessionState: packed({
                intent: { name: "TalkToAdvisor" },
                sessionAttributes: { route: "advisor", reason: "caller_request" },
            }),
            audioStream: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) },
        });
        expect(reply).toEqual({
            sessionId: "s1",
            transcript: "talk to an advisor",
            messages: ["I'll connect you."],
            choices: [{ text: "Apple", value: "how is Apple" }],
            intent: "TalkToAdvisor",
            route: "advisor",
            reason: "caller_request",
            audio: "AQID",
        });
    });

    it("accepts plain JSON and an empty reply", async () => {
        const reply = await toReply("s1", { messages: '[{"content":"Hi"}]' });
        expect(reply).toMatchObject({ messages: ["Hi"], intent: null, route: null, audio: null });
    });
});
