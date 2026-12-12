import {
  analyzeMarket,
  changeOver,
  dailyCloses,
  dailyVolatility,
  describeOutlook,
  detectOutlookRequest,
  outlookForContext,
  PricePoint,
  rsi,
  sma,
} from '@/lib/outlook'
import {
  ASSISTANT_STYLE,
  fitContext,
  isNearDuplicate,
  lastAssistantReply,
  replySimilarity,
  withConversationExtras,
} from '@/lib/ai'
import { migrateSettings, Settings } from '@/lib/settings'
import { shouldRunCheck } from '@/lib/throttle'
import { NETWORK_WARNING, RECEIVE_HINT, receiveShareMessage, SAME_ADDRESS_NOTE } from '@/lib/receive'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const T0 = Date.UTC(2026, 10, 10)

/** 30 days of hourly points following f(dayIndex as a fraction). */
function series(f: (d: number) => number, days = 30): PricePoint[] {
  const out: PricePoint[] = []
  for (let h = 0; h <= days * 24; h++) out.push([T0 + h * HOUR, f(h / 24)])
  return out
}

describe('outlook indicators', () => {
  it('computes SMA, daily closes and changes', () => {
    expect(sma([1, 2, 3, 4], 2)).toBe(3.5)
    expect(sma([1, 2], 3)).toBeNull()
    const pts = series((d) => 100 + d)
    expect(dailyCloses(pts).length).toBe(31)
    expect(changeOver(pts, DAY)).toBeCloseTo((1 / 129) * 100, 5)
    expect(changeOver(pts.slice(-10), 7 * DAY)).toBeNull()
  })

  it('RSI is 100 on straight gains, 0 on straight losses and ~50 when balanced', () => {
    const up = Array.from({ length: 20 }, (_, i) => 10 + i)
    const down = Array.from({ length: 20 }, (_, i) => 40 - i)
    const flip = Array.from({ length: 30 }, (_, i) => (i % 2 ? 11 : 10))
    expect(rsi(up)).toBe(100)
    expect(rsi(down)).toBe(0)
    expect(rsi(flip)!).toBeGreaterThan(40)
    expect(rsi(flip)!).toBeLessThan(60)
    expect(rsi([1, 2, 3])).toBeNull()
  })

  it('volatility is zero for a flat line and positive for a noisy one', () => {
    expect(dailyVolatility([5, 5, 5, 5])).toBe(0)
    expect(dailyVolatility([5, 6, 5, 6, 5])!).toBeGreaterThan(0.1)
  })
})

describe('analyzeMarket', () => {
  const coin = { id: 'solana', symbol: 'sol' }

  it('leans bullish on a steady uptrend with a range above-ish the price', () => {
    const o = analyzeMarket(
      series((d) => 100 * (1 + 0.01 * d) + Math.sin(d * 5)),
      coin,
    )!
    expect(o.symbol).toBe('SOL')
    expect(o.direction).toBe('up')
    expect(o.lean).toBe('bullish')
    expect(o.sma7!).toBeGreaterThan(o.sma25!)
    expect(o.likelyRangeUsd[0]).toBeLessThan(o.likelyRangeUsd[1])
    expect((o.likelyRangeUsd[0] + o.likelyRangeUsd[1]) / 2).toBeGreaterThan(o.priceUsd)
    expect(o.reasons.length).toBeGreaterThan(0)
    expect(o.supportUsd).toBeLessThanOrEqual(o.priceUsd)
    expect(o.resistanceUsd).toBeGreaterThanOrEqual(o.priceUsd)
  })

  it('leans bearish on a steady downtrend', () => {
    const o = analyzeMarket(
      series((d) => 200 * (1 - 0.012 * d) + Math.cos(d * 4)),
      coin,
    )!
    expect(o.direction).toBe('down')
    expect(o.lean).toBe('bearish')
    expect((o.likelyRangeUsd[0] + o.likelyRangeUsd[1]) / 2).toBeLessThan(o.priceUsd)
  })

  it('calls a flat, choppy market sideways', () => {
    const o = analyzeMarket(
      series((d) => 50 + 0.4 * Math.sin(d * 3)),
      coin,
    )!
    expect(o.direction).toBe('sideways')
    expect(o.lean).toBe('neutral')
  })

  it('returns null without enough history or with junk', () => {
    expect(
      analyzeMarket(
        series((d) => 10 + d, 3),
        coin,
      ),
    ).toBeNull()
    expect(analyzeMarket('nope', coin)).toBeNull()
    expect(analyzeMarket([[1, -5]], coin)).toBeNull()
  })

  it('has a compact context form and an offline sentence with a disclaimer', () => {
    const o = analyzeMarket(
      series((d) => 100 + d),
      coin,
    )!
    const c = outlookForContext(o)
    expect(c).toMatchObject({ coin: 'SOL', yourView: o.direction, likelyRangeUsd: o.likelyRangeUsd })
    expect(JSON.stringify(c).length).toBeLessThan(900)
    const text = describeOutlook(o, () => 0)
    expect(text).toMatch(/SOL/)
    expect(text).toMatch(/Not financial advice\.$/)
    expect(describeOutlook(o, () => 0.99)).not.toBe(text)
  })
})

describe('detectOutlookRequest', () => {
  it('spots "where is X going" questions and the coins in them', () => {
    expect(detectOutlookRequest('where is SOL going this week?')!.coins.map((c) => c.symbol)).toEqual(['SOL'])
    expect(detectOutlookRequest('bitcoin or eth, which one is bullish?')!.coins.map((c) => c.symbol)).toEqual([
      'BTC',
      'ETH',
    ])
    expect(detectOutlookRequest('should I buy bonk?')!.coins[0].id).toBe('bonk')
    expect(detectOutlookRequest('predict $FOO for me')!.unknownTickers).toEqual(['foo'])
  })

  it('defaults to SOL (and BTC for the market) only when a view is clearly asked for', () => {
    expect(detectOutlookRequest('give me your prediction')!.coins.map((c) => c.symbol)).toEqual(['SOL'])
    expect(detectOutlookRequest('is the crypto market bullish?')!.coins.map((c) => c.symbol)).toEqual(['SOL', 'BTC'])
    expect(detectOutlookRequest("how's it going")).toBeNull()
    expect(detectOutlookRequest('pay my circle in SOL')).toBeNull()
    expect(detectOutlookRequest('show me the trend')).toBeNull()
  })

  it('does not treat ordinary words as tickers', () => {
    const r = detectOutlookRequest('what do you think about the trend of SOL, share a link')!
    expect(r.coins.map((c) => c.symbol)).toEqual(['SOL'])
  })
})

describe('Ask conversation extras', () => {
  it('always carries the style rules and only adds the outlook when there is one', () => {
    const plain = withConversationExtras({ user: { name: 'Bromo' } })
    expect(plain.howToTalk).toBe(ASSISTANT_STYLE)
    expect(plain.marketOutlook).toBeUndefined()
    const withView = withConversationExtras({}, { outlook: [{ coin: 'SOL' }], outlookInstruction: 'x' })
    expect(withView.marketOutlook).toEqual([{ coin: 'SOL' }])
    const again = withConversationExtras({}, { avoidRepeating: 'SOL is $150.' })
    expect((again.avoidRepeating as { yourLastReply: string }).yourLastReply).toBe('SOL is $150.')
  })

  it('fits the context under the proxy limit, dropping low-value parts first', () => {
    const big = {
      howToTalk: ASSISTANT_STYLE,
      marketOutlook: [{ coin: 'SOL', why: ['a'] }],
      contacts: Array.from({ length: 800 }, (_, i) => `Contact number ${i}`),
      circles: Array.from({ length: 6 }, (_, i) => ({ name: `C${i}`, pad: 'x'.repeat(500) })),
    }
    const fit = fitContext(big)
    expect(JSON.stringify(fit).length).toBeLessThanOrEqual(13_500)
    expect(fit.contacts).toBeUndefined()
    expect(fit.marketOutlook).toBeDefined()
    expect(fit.howToTalk).toBe(ASSISTANT_STYLE)
    const small = { a: 1 }
    expect(fitContext(small)).toEqual(small)
  })

  it('flags near-identical replies but not different ones', () => {
    const a = 'SOL is $152, up 3% today. Looking strong this week.'
    expect(isNearDuplicate(a, a)).toBe(true)
    expect(isNearDuplicate('SOL is $152, up 3% today! Looking strong this week', a)).toBe(true)
    expect(isNearDuplicate('Bitcoin slipped to $91k overnight, sellers in charge.', a)).toBe(false)
    expect(isNearDuplicate(a, null)).toBe(false)
    expect(replySimilarity('', a)).toBe(0)
  })

  it('finds the last assistant reply', () => {
    expect(
      lastAssistantReply([
        { role: 'assistant', content: 'one' },
        { role: 'user', content: 'q' },
        { role: 'assistant', content: 'two' },
        { role: 'user', content: 'q2' },
      ]),
    ).toBe('two')
    expect(lastAssistantReply([{ role: 'user', content: 'q' }])).toBeNull()
  })
})

describe('settings: smart nudges always on', () => {
  const DEFAULTS: Settings = {
    proxyUrl: 'https://proxy.example',
    notifications: true,
    voiceReplies: true,
    name: '',
    avatarId: null,
    namePrompted: false,
    widgetShowBalance: true,
    widgetShowCircle: true,
    moneyAlerts: true,
  }
  it('drops a stored nudges:false (no switch any more)', () => {
    const s = migrateSettings({ nudges: false, notifications: false }, DEFAULTS)
    expect('nudges' in s).toBe(false)
    expect(s.notifications).toBe(false)
  })
})

describe('automatic payment checks', () => {
  it('runs first time, then at most once per gap unless forced', () => {
    expect(shouldRunCheck(null, 1000, 60_000)).toBe(true)
    expect(shouldRunCheck(1000, 30_000, 60_000)).toBe(false)
    expect(shouldRunCheck(1000, 61_000, 60_000)).toBe(true)
    expect(shouldRunCheck(1000, 2000, 60_000, true)).toBe(true)
    expect(shouldRunCheck(50_000, 1000, 60_000)).toBe(true)
  })
})

describe('receive copy', () => {
  it('one address for every Solana token, with a network warning in Share', () => {
    expect(SAME_ADDRESS_NOTE).toBe('Same address for SOL, USDC and any Solana token')
    expect(NETWORK_WARNING).toBe('Solana network only. Tokens sent on Ethereum, BSC or other networks will be lost.')
    expect(Object.keys(RECEIVE_HINT)).toEqual(['SOL', 'USDC', 'ANY'])
    const addr = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
    const msg = receiveShareMessage(addr)
    expect(msg.split('\n')).toContain(addr)
    expect(msg).toContain(NETWORK_WARNING)
  })
})
