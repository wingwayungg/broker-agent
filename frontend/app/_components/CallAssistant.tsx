"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "zustand";
import { browserCall } from "@/app/_lib/callAudio";
import { createCallStore, type Phase } from "@/app/_lib/callStore";

const STATUS: Record<Phase, string> = {
    idle: "Not connected",
    connecting: "Calling...",
    ready: "Your turn",
    recording: "Listening...",
    thinking: "Thinking...",
    speaking: "Assistant speaking",
    transferred: "Transferring to advisor",
    ended: "Call ended",
};

const PhoneIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
    </svg>
);

// The header button and the panel it opens. The panel is not modal, so the chat
// stays usable beside it.
export function CallAssistant() {
    const [open, setOpen] = useState(false);
    const [store] = useState(() => createCallStore(browserCall));
    const close = () => {
        store.getState().hangUp();
        setOpen(false);
    };

    useEffect(() => () => store.getState().hangUp(), [store]);

    return (
        <>
            <button
                type="button"
                className="call-button"
                aria-label="Call assistant"
                aria-expanded={open}
                onClick={() => (open ? close() : setOpen(true))}
            >
                <PhoneIcon />
                <span>
                    Call<span className="wide-only"> assistant</span>
                </span>
            </button>
            {/* In <body>, clear of the header's button styles. */}
            {open && createPortal(<CallPanel store={store} onClose={close} />, document.body)}
        </>
    );
}

function CallPanel({ store, onClose }: { store: ReturnType<typeof createCallStore>; onClose: () => void }) {
    const { phase, lines, choices, transfer, start, talk, say, hangUp } = useStore(store);
    const [text, setText] = useState("");
    const log = useRef<HTMLDivElement>(null);
    const onCall = !["idle", "transferred", "ended"].includes(phase);
    const canSpeak = phase === "ready" || phase === "speaking";

    useEffect(() => {
        if (log.current) log.current.scrollTop = log.current.scrollHeight;
    }, [lines, choices, transfer]);

    return (
        <aside className="call-panel" aria-label="Call assistant" onKeyDown={(e) => e.key === "Escape" && onClose()}>
            <div className="call-head">
                <div>
                    <h2>Call assistant</h2>
                    <p role="status" className={`call-status ${phase}`}>
                        {STATUS[phase]}
                    </p>
                </div>
                <button type="button" className="call-close" aria-label="Close" autoFocus onClick={onClose}>
                    ×
                </button>
            </div>

            <div className="call-log" ref={log} aria-live="polite">
                {phase === "idle" && (
                    <p className="call-intro">
                        A demo phone line built on Amazon Lex. Ask about your holdings or performance, or ask for an
                        advisor. Holdings and prices are sample data.
                    </p>
                )}
                {lines.map((line, i) => (
                    <div key={i} className={`call-line ${line.who}`}>
                        <span>{line.text}</span>
                        {line.intent && <small>Intent: {line.intent}</small>}
                    </div>
                ))}
                {transfer !== null && (
                    <div className="call-transfer">
                        <strong>Transferring to advisor</strong>
                        <span>{transfer} This is a demo, so no one will pick up.</span>
                    </div>
                )}
                {canSpeak && choices.length > 0 && (
                    <div className="call-choices">
                        {choices.map((choice) => (
                            <button key={choice.value} type="button" onClick={() => say(choice.value)}>
                                {choice.text}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            <div className="call-controls">
                {onCall ? (
                    <>
                        <div className="call-row">
                            <button
                                type="button"
                                className={`call-mic ${phase === "recording" ? "on" : ""}`}
                                disabled={!canSpeak && phase !== "recording"}
                                onClick={talk}
                            >
                                {phase === "recording" ? "Tap to send" : "Tap to talk"}
                            </button>
                            <button type="button" className="call-hangup" onClick={hangUp}>
                                Hang up
                            </button>
                        </div>
                        <form
                            className="call-row"
                            onSubmit={(e) => {
                                e.preventDefault();
                                if (!canSpeak || !text.trim()) return;
                                say(text);
                                setText("");
                            }}
                        >
                            <input
                                type="text"
                                aria-label="Type instead of talking"
                                placeholder="Or type here"
                                maxLength={200}
                                value={text}
                                onChange={(e) => setText(e.target.value)}
                            />
                            <button type="submit" disabled={!canSpeak || !text.trim()}>
                                Send
                            </button>
                        </form>
                    </>
                ) : (
                    <button type="button" className="call-mic" onClick={start}>
                        {phase === "idle" ? "Start call" : "Call again"}
                    </button>
                )}
            </div>
        </aside>
    );
}
