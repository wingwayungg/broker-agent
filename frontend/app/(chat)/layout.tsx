import { ChatShellProvider } from "@/app/_components/ChatShell";
import { Composer } from "@/app/_components/Composer";
import { Header } from "@/app/_components/Header";

// Header and Composer live here rather than in <Chat>, so they are sent before
// the thread is read and stay mounted from loading.tsx to the page and across
// navigations; <Chat> wires them up once it mounts. `modal` is the @modal slot,
// where the intercepted /login route opens its dialog over the chat.
export default function ChatLayout({ children, modal }: { children: React.ReactNode; modal: React.ReactNode }) {
    return (
        <ChatShellProvider>
            <Header />
            <main>{children}</main>
            <Composer />
            {modal}
        </ChatShellProvider>
    );
}
