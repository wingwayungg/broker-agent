import { connection } from "next/server";
import { botConfig } from "@/app/_lib/lex";
import { CallAssistant } from "./CallAssistant";

// Nothing unless this deployment has a bot. `connection()` makes that a check
// per request; prerendering would fix the build's answer (no bot) into the page.
export async function CallAssistantSlot() {
    await connection();
    return botConfig() ? <CallAssistant /> : null;
}
