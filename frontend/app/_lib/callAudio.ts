// The browser side of a call: the /api/ivr requests, the mic and the speaker.

import type { CallDeps, Playback, Recording } from "./callStore";
import { type CallReply, MAX_SECONDS, SAMPLE_RATE, toPcm16 } from "./ivr";

// One context, resumed on the "Start call" click, so that replies which arrive
// seconds later may still play (Safari blocks a new player by then).
let context: AudioContext | undefined;
const audioContext = () => (context ??= new AudioContext());

async function send(path: string, body?: BodyInit, contentType?: string) {
    const res = await fetch(`/api/ivr${path}`, {
        method: "POST",
        body,
        headers: contentType ? { "Content-Type": contentType } : undefined,
    });
    if (!res.ok) {
        const { detail } = (await res.json().catch(() => ({}))) as { detail?: string };
        throw new Error(detail ?? "The call assistant is unavailable.");
    }
    return (await res.json()) as CallReply;
}

const decodeAudio = (data: ArrayBuffer) => audioContext().decodeAudioData(data);

function play(audio: string): Playback {
    let source: AudioBufferSourceNode | undefined;
    let stopped = false;
    let finish = () => {};
    const done = new Promise<void>((resolve) => {
        finish = resolve;
        const bytes = Uint8Array.from(atob(audio), (c) => c.charCodeAt(0));
        decodeAudio(bytes.buffer).then((buffer) => {
            if (stopped) return;
            source = audioContext().createBufferSource();
            source.buffer = buffer;
            source.connect(audioContext().destination);
            source.onended = () => resolve();
            source.start();
        }, resolve);
    });
    return {
        done,
        stop() {
            stopped = true;
            source?.stop();
            finish();
        },
    };
}

// The browser records in its own format; Lex wants 16 kHz PCM.
async function toLexAudio(blob: Blob) {
    const recorded = await decodeAudio(await blob.arrayBuffer());
    const length = Math.min(Math.ceil(recorded.duration * SAMPLE_RATE), SAMPLE_RATE * MAX_SECONDS);
    // One output channel, so a stereo mic is mixed down.
    const offline = new OfflineAudioContext(1, length, SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = recorded;
    source.connect(offline.destination);
    source.start();
    return toPcm16((await offline.startRendering()).getChannelData(0));
}

async function record(): Promise<Recording> {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
    const stop = () => {
        if (recorder.state !== "inactive") recorder.stop();
        stream.getTracks().forEach((track) => track.stop());
    };
    recorder.start();
    const timer = setTimeout(stop, MAX_SECONDS * 1000);
    let cancelled = false;
    return {
        audio: stopped.then(() => {
            clearTimeout(timer);
            // A hung-up call's recording is dropped, so don't decode it.
            return cancelled ? new Uint8Array() : toLexAudio(new Blob(chunks, { type: recorder.mimeType }));
        }),
        stop,
        cancel() {
            cancelled = true;
            stop();
        },
    };
}

export const browserCall: CallDeps = {
    unlock: () => void audioContext().resume(),
    send,
    play,
    record,
};
