// Fulfillment for every intent of the Lex bot in lib/ivr-stack.ts.
import type { LexV2Event, LexV2Result } from 'aws-lambda'

// The demo positions from backend/app/broker_client.py, at fixed sample prices.
const HOLDINGS = [
  { symbol: 'AAPL', name: 'Apple', quantity: 150, avgCost: 341.741, price: 340 },
  { symbol: 'NVDA', name: 'Nvidia', quantity: 40, avgCost: 136.715, price: 180 },
  { symbol: 'MSFT', name: 'Microsoft', quantity: 60, avgCost: 457.488, price: 500 },
]

// Unmatched utterances in a row before the caller is sent to an advisor.
const MAX_FALLBACKS = 2

// No phone system is connected, so the reply says the transfer is only a demo.
const TRANSFER =
  'This is a demo just to show the flow of being transferred to an advisor. You are now transferred successfully. Goodbye.'

const button = (text: string, value: string) => ({ text, value })

// Each value is a phrase the bot already understands: clicking a button sends it as the caller's words.
const HOLDINGS_BUTTON = button('My holdings', 'what do I own')
const PERFORMANCE_BUTTON = button('My performance', 'how am I doing')
const ADVISOR_BUTTON = button('Talk to an advisor', 'talk to an advisor')
const MENU = [HOLDINGS_BUTTON, PERFORMANCE_BUTTON, ADVISOR_BUTTON]
// Four at most here: five make the card taller than the chat area of the Lex console's Test window.
const AFTER_PERFORMANCE = [
  button('Apple', 'how is Apple doing'),
  button('Nvidia', 'how is Nvidia doing'),
  HOLDINGS_BUTTON,
  ADVISOR_BUTTON,
]

const dollars = (amount: number) => `$${Math.round(Math.abs(amount)).toLocaleString('en-US')}`

function change(cost: number, value: number) {
  const diff = value - cost
  const percent = Math.abs((diff / cost) * 100).toFixed(1)
  return `${diff >= 0 ? 'up' : 'down'} ${dollars(diff)}, or ${percent}%`
}

function holdingsReply() {
  const lines = HOLDINGS.map(
    (h) => `${h.quantity} shares of ${h.name} worth ${dollars(h.quantity * h.price)}`,
  )
  const total = HOLDINGS.reduce((sum, h) => sum + h.quantity * h.price, 0)
  return `You hold ${new Intl.ListFormat('en-US').format(lines)}. The total is ${dollars(total)}.`
}

function performanceReply(event: LexV2Event) {
  const value = event.sessionState.intent.slots?.symbol?.value
  if (!value) {
    const cost = HOLDINGS.reduce((sum, h) => sum + h.quantity * h.avgCost, 0)
    const now = HOLDINGS.reduce((sum, h) => sum + h.quantity * h.price, 0)
    return `Your portfolio is ${change(cost, now)}, from what you paid.`
  }
  const symbol = value.resolvedValues[0] ?? value.interpretedValue
  const held = HOLDINGS.find((h) => h.symbol === symbol)
  if (!held) return `You don't hold ${value.originalValue}.`
  const moved = change(held.quantity * held.avgCost, held.quantity * held.price)
  return `${held.name} is ${moved}, from your average cost of $${held.avgCost.toFixed(2)}.`
}

function reply(
  event: LexV2Event,
  sessionAttributes: Record<string, string>,
  content: string,
  buttons?: ReturnType<typeof button>[],
  type: 'Close' | 'ElicitIntent' = 'Close',
): LexV2Result {
  // One line per turn. The caller's words are left out of the logs on purpose.
  console.log(
    JSON.stringify({ intent: event.sessionState.intent.name, ...sessionAttributes, action: type }),
  )
  return {
    sessionState: {
      sessionAttributes,
      dialogAction: { type },
      intent:
        type === 'Close' ? { ...event.sessionState.intent, state: 'Fulfilled' } : undefined,
    },
    messages: [
      { contentType: 'PlainText', content },
      ...(buttons
        ? [
            {
              contentType: 'ImageResponseCard' as const,
              imageResponseCard: { title: 'What next?', buttons },
            },
          ]
        : []),
    ],
  }
}

export async function handler(event: LexV2Event) {
  // A contact flow branches on `route` and `reason`, so neither survives into a later turn.
  const { fallbackCount, route, reason, ...attributes } = event.sessionState.sessionAttributes ?? {}
  const toAdvisor = (why: string) => ({ ...attributes, route: 'advisor', reason: why })

  switch (event.sessionState.intent.name) {
    case 'ViewHoldings':
      return reply(event, attributes, holdingsReply(), MENU)
    case 'CheckPerformance':
      return reply(event, attributes, performanceReply(event), AFTER_PERFORMANCE)
    case 'Welcome':
      return reply(event, attributes, 'Hi, how can I help you today?', MENU)
    case 'TalkToAdvisor':
      return reply(event, toAdvisor('caller_request'), `I'll connect you with an advisor. ${TRANSFER}`)
    default: {
      const misses = Number(fallbackCount ?? 0) + 1
      if (misses >= MAX_FALLBACKS) {
        return reply(
          event,
          toAdvisor('not_understood'),
          `I'm still not getting it, so I'll connect you with an advisor. ${TRANSFER}`,
        )
      }
      return reply(
        event,
        { ...attributes, fallbackCount: String(misses) },
        "Sorry, I didn't catch that. Ask about your holdings or performance, or ask for an advisor.",
        MENU,
        'ElicitIntent',
      )
    }
  }
}
