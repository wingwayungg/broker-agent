import Link from "next/link";
import { auth } from "@/auth";
import { SignOutButton } from "./SignOutButton";

// Reads the session cookie, so <Header> renders it under a <Suspense>.
export async function AuthButton() {
    const user = (await auth())?.user;
    if (!user) {
        return (
            <Link className="signin" href="/login">
                Sign in
            </Link>
        );
    }
    return (
        <div className="account">
            <span className="account-name">{user.name ?? user.email}</span>
            <SignOutButton />
        </div>
    );
}
