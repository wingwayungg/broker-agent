// Text chat with the BrokerIvr bot. Lex V2 only speaks first when the client starts the session,
// so this starts it on the Welcome intent, then sends each typed line with RecognizeText.
// A reply's buttons are listed with numbers; typing a number sends that button's value.
// The script exits once a reply routes to an advisor.
// Usage: AWS_PROFILE=lex-demo pnpm chat <BotId>   (BotId is the stack's output)
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { gunzipSync } from 'node:zlib'
import {
  LexRuntimeV2Client,
  type Message,
  PutSessionCommand,
  RecognizeTextCommand,
} from '@aws-sdk/client-lex-runtime-v2'

const [botId] = process.argv.slice(2)
if (!botId) {
  console.error('Usage: pnpm chat <BotId>')
  process.exit(1)
}

// The built-in alias that always points at the DRAFT bot, as in lib/ivr-stack.ts.
const TEST_ALIAS_ID = 'TSTALIASID'
const LOCALE = 'en_US'

const client = new LexRuntimeV2Client({ region: 'ca-central-1' })
const session = { botId, botAliasId: TEST_ALIAS_ID, localeId: LOCALE, sessionId: randomUUID() }

// PutSession returns its messages as a string: JSON, or base64 gzip of JSON. Accept either.
function greetingMessages(raw: string | undefined) {
  if (!raw) return []
  let text = raw
  try {
    JSON.parse(raw)
  } catch {
    text = gunzipSync(Buffer.from(raw, 'base64')).toString('utf8')
  }
  return JSON.parse(text) as Message[]
}

// The buttons of the latest reply, so that typing a button's number presses it.
let buttons: { value?: string }[] = []

function say(messages: Message[]) {
  buttons = []
  for (const { content, imageResponseCard } of messages) {
    if (content) console.log(`bot> ${content}`)
    for (const button of imageResponseCard?.buttons ?? []) {
      buttons.push(button)
      console.log(`     [${buttons.length}] ${button.text}`)
    }
  }
}

// Start on the Welcome intent. Delegate lets Lex run its fulfillment, which returns the greeting.
const greeting = await client.send(
  new PutSessionCommand({
    ...session,
    responseContentType: 'text/plain; charset=utf-8',
    sessionState: {
      dialogAction: { type: 'Delegate' },
      intent: { name: 'Welcome', state: 'InProgress' },
    },
  }),
)
say(greetingMessages(greeting.messages))

const rl = createInterface({ input: process.stdin, output: process.stdout })
rl.on('close', () => process.exit(0)) // Ctrl+D, or a handoff
for (;;) {
  const line = await rl.question('you> ')
  if (!line.trim()) continue
  const text = buttons[Number(line) - 1]?.value ?? line
  const reply = await client.send(new RecognizeTextCommand({ ...session, text }))
  say(reply.messages ?? [])
  // A handoff to an advisor ends the chat.
  if (reply.sessionState?.sessionAttributes?.route === 'advisor') rl.close()
}
