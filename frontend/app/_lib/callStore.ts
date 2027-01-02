// One phone call with the IVR bot. The network and audio come in as `deps`, so
// the call's states can be tested without either.

import { createStore } from "zustand/vanilla";
import { AUDIO_TYPE, type CallReply, type Choice, TEXT_TYPE } from "./ivr";

export type Phase = "idle" | "connecting" | "ready" | "recording" | "thinking" | "speaking" | "transferred" | "ended";

export type Line = { who: "bot" | "caller" | "error"; text: string; intent?: string };

export type Playback = { done: Promise<void>; stop(): void };
export type Recording = {
    // Resolves with PCM once stopped, by `stop` or at the time limit.
    audio: Promise<Uint8Array>;
    stop(): void;
    cancel(): void;
};

export type CallDeps = {
    // Must be called from a click, or the browser won't play the replies.
    unlock(): void;
    send(path: string, body?: BodyInit, contentType?: string): Promise<CallReply>;
    play(audio: string): Playback;
    record(): Promise<Recording>;
};

export type CallState = {
    phase: Phase;
    lines: Line[];
    choices: Choice[];
    // Why the bot handed the caller to an advisor, once it has.
    transfer: string | null;
    start(): Promise<void>;
    // The mic button: starts recording, or sends what was recorded.
    talk(): Promise<void>;
    say(text: string): Promise<void>;
    hangUp(): void;
};

const REASONS: Record<string, string> = {
    caller_request: "You asked for an advisor.",
    not_understood: "The assistant didn't understand twice in a row.",
};

export function createCallStore(deps: CallDeps) {
    let sessionId = "";
    // Bumped when a call starts or ends, so that a late reply, recording or
    // playback from an earlier call changes nothing.
    let call = 0;
    let playback: Playback | null = null;
    let recording: Recording | null = null;
    let opening = false;

    const quiet = () => {
        playback?.stop();
        recording?.cancel();
        playback = recording = null;
    };

    return createStore<CallState>()((set, get) => {
        const addLine = (line: Line) => set((s) => ({ lines: [...s.lines, line] }));

        const fail = (error: unknown, phase: Phase) => {
            addLine({ who: "error", text: error instanceof Error ? error.message : "Something went wrong." });
            set({ phase });
        };

        // Shows a reply and speaks it, then hands the turn back to the caller.
        const receive = async (reply: CallReply, mine: number) => {
            for (const text of reply.messages) addLine({ who: "bot", text });
            const transfer = reply.route === "advisor" ? (REASONS[reply.reason ?? ""] ?? "") : null;
            const after: Phase = transfer === null ? "ready" : "transferred";
            set({ choices: reply.choices, transfer, phase: reply.audio ? "speaking" : after });
            if (!reply.audio) return;
            const current = (playback = deps.play(reply.audio));
            await current.done;
            // Unless the caller has since interrupted or hung up.
            if (mine === call && playback === current) set({ phase: after });
        };

        const turn = async (body: BodyInit, contentType: string, typed?: string) => {
            const mine = call;
            set({ phase: "thinking", choices: [] });
            if (typed) addLine({ who: "caller", text: typed });
            try {
                const reply = await deps.send(`/session/${sessionId}/turn`, body, contentType);
                if (mine !== call) return;
                const intent = reply.intent ?? undefined;
                if (typed) {
                    // The line is already up; it only lacks its intent.
                    set((s) => ({
                        lines: s.lines.map((l, i) => (i === s.lines.length - 1 ? { ...l, intent } : l)),
                    }));
                } else {
                    addLine({ who: "caller", text: reply.transcript || "(nothing heard)", intent });
                }
                await receive(reply, mine);
            } catch (error) {
                if (mine === call) fail(error, "ready");
            }
        };

        const canSpeak = () => ["ready", "speaking"].includes(get().phase);

        return {
            phase: "idle",
            lines: [],
            choices: [],
            transfer: null,

            async start() {
                quiet();
                deps.unlock();
                const mine = ++call;
                set({ phase: "connecting", lines: [], choices: [], transfer: null });
                try {
                    const reply = await deps.send("/session");
                    if (mine !== call) return;
                    sessionId = reply.sessionId;
                    await receive(reply, mine);
                } catch (error) {
                    if (mine === call) fail(error, "ended");
                }
            },

            async talk() {
                if (recording) return recording.stop();
                if (!canSpeak() || opening) return;
                // Talking over the bot cuts it off.
                playback?.stop();
                playback = null;
                const mine = call;
                // The browser may sit on its permission prompt here.
                opening = true;
                let current: Recording;
                try {
                    current = await deps.record();
                } catch {
                    if (mine === call) {
                        fail(new Error("No microphone. Use the buttons or type instead."), "ready");
                    }
                    return;
                } finally {
                    opening = false;
                }
                if (mine !== call) return current.cancel();
                recording = current;
                set({ phase: "recording" });
                try {
                    const audio = await current.audio;
                    if (recording !== current) return;
                    recording = null;
                    await turn(new Blob([audio as BlobPart]), AUDIO_TYPE);
                } catch {
                    if (recording !== current) return;
                    recording = null;
                    fail(new Error("That recording couldn't be read. Try again."), "ready");
                }
            },

            async say(text) {
                const words = text.trim();
                if (!words || !canSpeak() || opening) return;
                playback?.stop();
                playback = null;
                await turn(words, TEXT_TYPE, words);
            },

            hangUp() {
                if (get().phase === "idle") return;
                call++;
                quiet();
                set({ phase: "ended", choices: [] });
            },
        };
    });
}
