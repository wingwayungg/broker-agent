import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { auth } from "@/auth";
import { LoginForm } from "@/app/_components/LoginForm";
import { safeCallback } from "@/app/_lib/authRedirect";

export const metadata: Metadata = { title: "Sign in" };

type Props = { searchParams: Promise<{ callbackUrl?: string; error?: string }> };

export default function LoginPage({ searchParams }: Props) {
    // Reads the query and the session, so it streams in after the static shell.
    return (
        <Suspense fallback={null}>
            <Login searchParams={searchParams} />
        </Suspense>
    );
}

async function Login({ searchParams }: Props) {
    const { callbackUrl, error } = await searchParams;
    const target = safeCallback(callbackUrl);
    if ((await auth())?.user) redirect(target);
    return (
        <main className="login-page">
            <LoginForm callbackUrl={target} failed={Boolean(error)} />
            <Link href="/" className="login-skip">
                Continue without signing in
            </Link>
        </main>
    );
}
