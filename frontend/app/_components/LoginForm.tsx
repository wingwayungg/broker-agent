"use client";

import { signIn } from "next-auth/react";
import { Logo } from "./Logo";

const GOOGLE_PATH =
    "M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62zM9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.33-1.58-5.04-3.7H.96v2.34A9 9 0 0 0 9 18zM3.96 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.28-1.72V4.94H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.06l3-2.34zM9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.94l3 2.34C4.67 5.16 6.66 3.58 9 3.58z";

// Shared by the /login page and the dialog over the chat.
export function LoginForm({ callbackUrl = "/", failed = false }: { callbackUrl?: string; failed?: boolean }) {
    return (
        <div className="login-card">
            <Logo />
            <h1 id="login-title">Sign in</h1>
            <p>Sign in to keep your conversations with the agent.</p>
            {failed && (
                <p className="login-error" role="alert">
                    Sign-in didn’t complete. Try again.
                </p>
            )}
            <button type="button" className="google" onClick={() => signIn("google", { callbackUrl })}>
                <svg viewBox="0 0 18 18" aria-hidden="true">
                    <path fill="currentColor" d={GOOGLE_PATH} />
                </svg>
                Continue with Google
            </button>
        </div>
    );
}
