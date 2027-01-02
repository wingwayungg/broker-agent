import { describe, expect, it, vi } from "vitest";
import { type CallDeps, createCallStore, type Recording } from "./callStore";
import { AUDIO_TYPE, type CallReply, TEXT_TYPE } from "./ivr";

const reply = (over: Partial<CallReply> = {}): CallReply => ({
    sessionId: "s1",
    transcript: "",
    messages: ["Hello"],
    choices: [],
    intent: "Welcome",
    route: null,
    reason: null,
    audio: null,
    ...over,
});

function recording() {
    let finish: (audio: Uint8Array) => void = () => {};
    const audio = new Promise<Uint8Array>((resolve) => (finish = resolve));
    return { audio, stop: vi.fn(() => finish(new Uint8Array([1, 2]))), cancel: vi.fn() } satisfies Recording;
}

function setup(over: Partial<Pick<CallDeps, "record">> = {}) {
    const deps = {
        unlock: vi.fn(),
        send: vi.fn<CallDeps["send"]>(async () => reply()),
        play: vi.fn(() => ({ done: Promise.resolve(), stop: vi.fn() })),
        record: vi.fn(async (): Promise<Recording> => recording()),
        ...over,
    };
    const store = createCallStore(deps);
    return { deps, store, state: () => store.getState() };
}

describe("call store", () => {
    it("greets, then sends a typed turn with its intent", async () => {
        const { deps, state } = setup();
        await state().start();
        expect(state().phase).toBe("ready");

        deps.send.mockResolvedValueOnce(reply({ messages: ["You hold..."], intent: "ViewHoldings" }));
        await state().say(" what do I own ");
        expect(deps.send).toHaveBeenLastCalledWith("/session/s1/turn", "what do I own", TEXT_TYPE);
        expect(state().lines).toEqual([
            { who: "bot", text: "Hello" },
            { who: "caller", text: "what do I own", intent: "ViewHoldings" },
            { who: "bot", text: "You hold..." },
        ]);
    });

    it("sends a recording and shows what Lex heard", async () => {
        const { deps, state } = setup();
        await state().start();
        const done = state().talk();
        await vi.waitFor(() => expect(state().phase).toBe("recording"));
        deps.send.mockResolvedValueOnce(reply({ transcript: "how am I doing", intent: "CheckPerformance" }));
        await state().talk();
        await done;
        expect(deps.send.mock.calls.at(-1)?.[2]).toBe(AUDIO_TYPE);
        expect(state().lines.at(-2)).toEqual({ who: "caller", text: "how am I doing", intent: "CheckPerformance" });
    });

    it("ends the turn-taking when the bot transfers", async () => {
        const { deps, state } = setup();
        await state().start();
        deps.send.mockResolvedValueOnce(reply({ route: "advisor", reason: "caller_request", audio: "AQID" }));
        await state().say("advisor");
        expect(state().phase).toBe("transferred");
        expect(state().transfer).toBe("You asked for an advisor.");
        await state().say("hello?");
        expect(deps.send).toHaveBeenCalledTimes(2);
    });

    it("drops a reply that arrives after hanging up", async () => {
        let answer: (reply: CallReply) => void = () => {};
        const { deps, state } = setup();
        deps.send.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
        const started = state().start();
        state().hangUp();
        answer(reply({ audio: "AQID" }));
        await started;
        expect(state()).toMatchObject({ phase: "ended", lines: [] });
        expect(deps.play).not.toHaveBeenCalled();
    });

    it("cancels the mic on hang up without sending", async () => {
        const mic = recording();
        const { deps, state } = setup({ record: vi.fn(async () => mic) });
        await state().start();
        void state().talk();
        await vi.waitFor(() => expect(state().phase).toBe("recording"));
        state().hangUp();
        expect(mic.cancel).toHaveBeenCalled();
        mic.stop();
        await mic.audio;
        expect(deps.send).toHaveBeenCalledTimes(1);
    });

    it("says so when there is no microphone", async () => {
        const { state } = setup({ record: vi.fn(async () => Promise.reject(new Error("denied"))) });
        await state().start();
        await state().talk();
        expect(state().phase).toBe("ready");
        expect(state().lines.at(-1)?.who).toBe("error");
    });
});
