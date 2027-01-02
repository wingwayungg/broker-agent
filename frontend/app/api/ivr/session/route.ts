import { answerCall } from "@/app/_lib/ivrRoute";
import { greet } from "@/app/_lib/lex";

// Starts a call: a new Lex session, opened with the bot's spoken greeting.
export function POST(req: Request) {
    return answerCall(req, (bot) => greet(bot, crypto.randomUUID()));
}
