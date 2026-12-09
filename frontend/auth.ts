import type { NextAuthOptions } from "next-auth";
import { getServerSession } from "next-auth";
import Google from "next-auth/providers/google";

// Sessions are stateless JWT cookies (the default without an adapter): the app
// has no user table. NEXTAUTH_SECRET signs them; in production NEXTAUTH_URL must
// be the public origin, since behind Fly's proxy v4 can't derive it.
export const authOptions: NextAuthOptions = {
    providers: [
        Google({
            clientId: process.env.GOOGLE_CLIENT_ID ?? "",
            clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
        }),
    ],
    // Errors land on the same page instead of v4's built-in error page.
    pages: { signIn: "/login", error: "/login" },
};

export const auth = () => getServerSession(authOptions);
