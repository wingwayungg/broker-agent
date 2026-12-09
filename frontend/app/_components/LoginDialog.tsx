"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

// Rendered by the intercepted /login route, over the page the visitor was on.
// Every way of closing it (Escape, the backdrop, the button) ends in the native
// close event, which steps back in history to that page.
export function LoginDialog({ children }: { children: React.ReactNode }) {
    const ref = useRef<HTMLDialogElement>(null);
    const router = useRouter();

    useEffect(() => {
        const dialog = ref.current;
        if (dialog && !dialog.open) dialog.showModal();
    }, []);

    return (
        <dialog
            ref={ref}
            className="login-dialog"
            aria-labelledby="login-title"
            onClose={() => router.back()}
            onClick={(e) => {
                if (e.target === e.currentTarget) ref.current?.close();
            }}
        >
            <button type="button" className="login-close" aria-label="Close" onClick={() => ref.current?.close()}>
                ×
            </button>
            {children}
        </dialog>
    );
}
