// The "Call assistant" API: what /api/ivr/* returns, shared with the browser.

export type Choice = { text: string; value: string };

export type CallReply = {
    sessionId: string;
    // The caller's words as Lex heard them; empty for the greeting or silence.
    transcript: string;
    messages: string[];
    choices: Choice[];
    intent: string | null;
    // "advisor" when the bot hands the caller over, with why.
    route: string | null;
    reason: string | null;
    // The spoken reply, base64 MP3.
    audio: string | null;
};

// Lex takes 16-bit little-endian mono PCM at this rate, at most 15 seconds a turn.
export const SAMPLE_RATE = 16_000;
export const MAX_SECONDS = 15;
export const MAX_AUDIO_BYTES = SAMPLE_RATE * 2 * MAX_SECONDS;
export const MAX_TEXT_BYTES = 1024;
export const AUDIO_TYPE = "audio/l16; rate=16000; channels=1";
export const TEXT_TYPE = "text/plain; charset=utf-8";

// Web Audio samples are floats in [-1, 1].
export function toPcm16(samples: Float32Array) {
    const view = new DataView(new ArrayBuffer(samples.length * 2));
    samples.forEach((sample, i) => {
        const s = Math.max(-1, Math.min(1, sample));
        view.setInt16(i * 2, Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), true);
    });
    return new Uint8Array(view.buffer);
}
