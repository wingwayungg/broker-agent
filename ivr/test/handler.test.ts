import type { LexV2Event, LexV2Slots } from 'aws-lambda'
import { describe, expect, it, vi } from 'vitest'
import { handler } from '../lambda/handler.ts'

vi.spyOn(console, 'log').mockImplementation(() => {})

// Only the fields the handler reads.
function turn(name: string, sessionAttributes: Record<string, string> = {}, slots: LexV2Slots = {}) {
  return handler({
    sessionState: { sessionAttributes, intent: { name, slots } },
  } as unknown as LexV2Event)
}

const symbol = (originalValue: string, resolved: string): LexV2Slots => ({
  symbol: { shape: 'Scalar', value: { originalValue, resolvedValues: [resolved] } },
})

const said = (result: Awaited<ReturnType<typeof turn>>) => {
  const message = result.messages?.[0]
  return message && 'content' in message ? message.content : ''
}

const buttons = (result: Awaited<ReturnType<typeof turn>>) => {
  const message = result.messages?.[1]
  return message && 'imageResponseCard' in message
    ? message.imageResponseCard.buttons?.map((b) => b.text)
    : undefined
}

const MENU = ['My holdings', 'My performance', 'Talk to an advisor']
const AFTER_PERFORMANCE = ['Apple', 'Nvidia', 'My holdings', 'Talk to an advisor']

describe('buttons', () => {
  it.each(['Welcome', 'ViewHoldings', 'FallbackIntent'])('offers the menu on %s', async (intent) => {
    expect(buttons(await turn(intent))).toEqual(MENU)
  })

  it.each([
    ['the portfolio', { symbol: null }],
    ['a held stock', symbol('apple', 'AAPL')],
    ['a stock not held', symbol('Tesla', 'TSLA')],
  ])('offers stocks and the menu after performance of %s', async (_, slots) => {
    expect(buttons(await turn('CheckPerformance', {}, slots))).toEqual(AFTER_PERFORMANCE)
  })

  it('offers nothing once the caller is routed to an advisor', async () => {
    expect((await turn('TalkToAdvisor')).messages).toHaveLength(1)
    expect((await turn('FallbackIntent', { fallbackCount: '1' })).messages).toHaveLength(1)
  })
})

describe('self-service', () => {
  it('reads out every holding and the total', async () => {
    const result = await turn('ViewHoldings')
    expect(said(result)).toBe(
      'You hold 150 shares of Apple worth $51,000, 40 shares of Nvidia worth $7,200, ' +
        'and 60 shares of Microsoft worth $30,000. The total is $88,200.',
    )
    expect(result.sessionState.dialogAction.type).toBe('Close')
    expect(result.sessionState.intent?.state).toBe('Fulfilled')
  })

  it('reports the whole portfolio when no stock is named', async () => {
    const result = await turn('CheckPerformance', {}, { symbol: null })
    expect(said(result)).toBe('Your portfolio is up $4,021, or 4.8%, from what you paid.')
  })

  it('reports one stock against its average cost', async () => {
    const result = await turn('CheckPerformance', {}, symbol('apple', 'AAPL'))
    expect(said(result)).toBe('Apple is down $261, or 0.5%, from your average cost of $341.74.')
  })

  it('says when the stock is not held', async () => {
    const result = await turn('CheckPerformance', {}, symbol('Tesla', 'TSLA'))
    expect(said(result)).toBe("You don't hold Tesla.")
  })
})

describe('greeting', () => {
  it('says hello when the conversation starts', async () => {
    const result = await turn('Welcome')
    expect(said(result)).toBe('Hi, how can I help you today?')
    expect(result.sessionState.dialogAction.type).toBe('Close')
  })

  it('clears an earlier miss and route when the caller says hi again', async () => {
    const result = await turn('Welcome', { fallbackCount: '1', route: 'advisor', reason: 'caller_request' })
    expect(result.sessionState.sessionAttributes).toEqual({})
  })
})

describe('routing to an advisor', () => {
  it('says the transfer is a demo and says goodbye, on both routes', async () => {
    const ending =
      'This is a demo just to show the flow of being transferred to an advisor. You are now transferred successfully. Goodbye.'
    expect(said(await turn('TalkToAdvisor'))).toBe(`I'll connect you with an advisor. ${ending}`)
    expect(said(await turn('FallbackIntent', { fallbackCount: '1' }))).toBe(
      `I'm still not getting it, so I'll connect you with an advisor. ${ending}`,
    )
  })

  it('flags the session when the caller asks', async () => {
    const result = await turn('TalkToAdvisor')
    expect(result.sessionState.sessionAttributes).toEqual({
      route: 'advisor',
      reason: 'caller_request',
    })
  })

  it('re-prompts after one miss and routes after two in a row', async () => {
    const first = await turn('FallbackIntent')
    expect(first.sessionState.dialogAction.type).toBe('ElicitIntent')
    expect(first.sessionState.sessionAttributes).toEqual({ fallbackCount: '1' })

    const second = await turn('FallbackIntent', first.sessionState.sessionAttributes)
    expect(second.sessionState.dialogAction.type).toBe('Close')
    expect(second.sessionState.sessionAttributes).toEqual({
      route: 'advisor',
      reason: 'not_understood',
    })
  })

  it('forgets the miss count and old route once self-service works', async () => {
    const result = await turn('ViewHoldings', {
      fallbackCount: '1',
      route: 'advisor',
      reason: 'caller_request',
      locale: 'kept',
    })
    expect(result.sessionState.sessionAttributes).toEqual({ locale: 'kept' })
  })
})
