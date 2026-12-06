"use client";

import { useEffect, useRef, useState } from "react";
import { useChat } from "./ChatShell";

export function Composer() {
    const unavailable = useChat((s) => !s.live || s.busy);
    const send = useChat((s) => s.send);
    const [text, setText] = useState("");
    const blank = text.trim() === "";
    const input = useRef<HTMLInputElement>(null);
    // Focus returns after a send this box made, not when a page that re-joined
    // a run becomes idle (that would pop the keyboard on a phone).
    const sent = useRef(false);

    useEffect(() => {
        if (!unavailable && sent.current) {
            sent.current = false;
            input.current?.focus();
        }
    }, [unavailable]);

    return (
        <footer>
            <form
                id="input-card"
                onSubmit={(e) => {
                    e.preventDefault();
                    if (blank || unavailable) return;
                    sent.current = true;
                    setText("");
                    const message = text.trim();
                    send(message);
                }}
            >
                <input
                    id="input"
                    ref={input}
                    type="text"
                    placeholder="Ask the AI assistant about your portfolio, a stock, or a 10-K..."
                    autoComplete="off"
                    aria-label="Message"
                    value={text}
                    disabled={unavailable}
                    onChange={(e) => setText(e.target.value)}
                />
                <button id="send" type="submit" disabled={blank || unavailable}>
                    Send
                </button>
            </form>
        </footer>
    );
}
