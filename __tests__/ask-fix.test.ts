// Round 13 fix: Ask must answer questions, never open screens by itself, and keep working without AI.
import fs from 'fs'
import path from 'path'
import {
  ACTION_CHIPS,
  ASK_SCREENS,
  askTarget,
  buildAssistantContext,
  isSafeAskRoute,
  MARKET_CHIPS,
  parseAiReply,
  SEEKER_CHIPS,
  suggestionChips,
} from '@/lib/ai'
import {
  asksToOpen,
  describeCompare,
  describeHistory,
  describeMovers,
  describePrice,
  describeTrending,
  detectLocalQuestion,
  detectMarketQuestion,
  gateIntent,
  isPlaceholderReply,
  localAnswer,
  parseOpenRequest,
  userAskedFor,
} from '@/lib/ask-local'
import { keys, makeCircle } from './fixtures'

const [A, B, C] = keys
const QUESTIONS = [
  "What's my wallet worth?",
  'Who is behind on payments in my Circles?',
  'When is my next Circle payout?',
  'How much is in my wallet',
]
const now = new Date('2026-12-13T12:00:00Z')
const demo = makeCircle({ id: 'demo000001', name: 'Demo', startDate: '2026-12-13', members: [B, A, C], amountUsd: 0.1 })

function ctx(over: Record<string, unknown> = {}) {
  return {
    ...buildAssistantContext({
      address: A,
      userName: 'Bromo',
      circles: [demo],
      names: { [B]: 'Demo2', [C]: 'Sam' },
      walletUsd: 12.5,
      teza8Wallet: { address: C, valueUsd: 3.25, holdings: [] },
      now,
    }),
    ...over,
  }
}

describe('Ask fix: no screen unless asked', () => {
  it('drops a navigate action for every question the user recorded', () => {
    for (const q of QUESTIONS) {
      const ai = parseAiReply({ reply: 'Opening that for you.', action: { type: 'navigate', screen: 'circles' } })
      expect(gateIntent(ai.intent, q)).toBeNull()
      expect(isPlaceholderReply(ai.reply)).toBe(true)
      expect(userAskedFor('navigate', q)).toBe(false)
    }
  })
  it('keeps navigate only for explicit open requests', () => {
    expect(gateIntent({ type: 'navigate', screen: 'circles' }, 'open Circles')).toEqual({
      type: 'navigate',
      screen: 'circles',
    })
    expect(asksToOpen('take me to settings')).toBe(true)
    expect(asksToOpen('show me who owes')).toBe(false)
    expect(parseOpenRequest('open Circles')).toEqual({ screen: 'circles' })
    expect(parseOpenRequest('take me to settings')).toEqual({ screen: 'settings' })
    expect(parseOpenRequest('open my Family circle')).toEqual({ screen: 'circle', circle: 'family' })
    expect(parseOpenRequest("What's my wallet worth?")).toBeNull()
  })
  it('money and prediction actions need the user to ask, not a question', () => {
    expect(gateIntent({ type: 'pay_circle' }, 'When is my next Circle payout?')).toBeNull()
    expect(gateIntent({ type: 'pay_circle' }, 'Pay my Demo share')).toEqual({ type: 'pay_circle' })
    expect(gateIntent({ type: 'start_prediction' }, 'Start a 5 minute BTC prediction')).not.toBeNull()
    expect(gateIntent({ type: 'send', amount: 1, token: 'USDC', to: 'Sam' }, 'how do I send money?')).toBeNull()
  })
  it('every screen route exists and unknown or empty routes are refused', () => {
    const app = path.join(__dirname, '..', 'app')
    for (const [screen, route] of Object.entries(ASK_SCREENS)) {
      const target = askTarget(screen)
      expect(target).not.toBeNull()
      if (target && 'path' in target) {
        const file = route.slice(1)
        const exists = ['.tsx', '/index.tsx'].some((ext) => fs.existsSync(path.join(app, file + ext)))
        expect(`${screen}:${exists}`).toBe(`${screen}:true`)
      }
    }
    expect(askTarget('wallet')).toEqual({ tab: 'index' })
    expect(askTarget('nowhere')).toBeNull()
    expect(isSafeAskRoute('')).toBe(false)
    expect(isSafeAskRoute('/')).toBe(false)
    expect(isSafeAskRoute('/wallet')).toBe(false)
    expect(isSafeAskRoute('/circle/demo000001?share=1')).toBe(true)
    expect(isSafeAskRoute('/convert')).toBe(true)
  })
  it('the Ask screen never navigates on its own and never says "Opening that for you."', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'app', '(tabs)', 'voice.tsx'), 'utf8')
    expect(src).not.toMatch(/setTimeout\(\(\) => router\.push/)
    expect(src).not.toMatch(/Opening that for you/)
    expect(src).not.toMatch(/key=\{i\}/)
    expect(src).not.toMatch(/exiting=/)
    expect(src.match(/Thinking…/g)?.length).toBe(1)
  })
})

describe('Ask fix: local answers', () => {
  it('answers the common questions from local data', () => {
    const c = ctx()
    expect(localAnswer("What's my wallet worth?", c)).toBe(
      'Together your wallets hold $15.75: $12.50 in Phantom and $3.25 in your Teza8 Wallet.',
    )
    expect(localAnswer('How much is in my wallet', c)).toMatch(/\$15\.75/)
    expect(localAnswer('Who is behind on payments in my Circles?', c)).toMatch(/Demo: .*you|Demo: .*Sam/)
    expect(localAnswer('When is my next Circle payout?', c)).toMatch(/from Demo on 2026-12-20/)
    expect(localAnswer('How many Circles am I in?', c)).toBe("You're in 1 Circle: Demo.")
    expect(localAnswer("What's my name?", c)).toBe("You're Bromo.")
    expect(localAnswer('Are there any open predictions?', c)).toMatch(/No predictions are open/)
    expect(localAnswer('Tell me a joke', c)).toBeNull()
  })
  it('handles a missing wallet and no Circles', () => {
    const none = buildAssistantContext({ address: null, circles: [], now })
    expect(localAnswer("What's my wallet worth?", none)).toMatch(/isn't connected/)
    expect(localAnswer('Who is behind on payments?', none)).toMatch(/not in any Circles/)
  })
  it('detects the questions it can answer', () => {
    expect(detectLocalQuestion('Move SOL to my Teza8 wallet')).toBeNull()
    expect(detectLocalQuestion('What do I owe?')).toBe('next_due')
  })
})

describe('Ask fix: market and Seeker questions', () => {
  it('detects market questions', () => {
    expect(detectMarketQuestion('Top gainers today')).toEqual({ kind: 'top_gainers' })
    expect(detectMarketQuestion("What's trending on CoinGecko?")).toEqual({ kind: 'trending' })
    expect(detectMarketQuestion('How is SOL doing this week?')).toEqual({
      kind: 'history',
      id: 'solana',
      label: 'Solana',
      days: 7,
    })
    expect(detectMarketQuestion('BTC vs ETH today')).toEqual({ kind: 'compare', ids: ['bitcoin', 'ethereum'] })
    expect(detectMarketQuestion("What's SKR trading at?")).toEqual({ kind: 'price', id: 'seeker', label: 'SKR' })
    expect(detectMarketQuestion('What is the Seeker phone?')).toEqual({ kind: 'seeker_phone' })
    expect(detectMarketQuestion("What's my wallet worth?")).toBeNull()
  })
  it('turns CoinGecko data into plain answers', () => {
    const rows = [
      { id: 'a', name: 'Alpha', symbol: 'a', current_price: 2, price_change_percentage_24h: 4 },
      { id: 'b', name: 'Beta', symbol: 'b', current_price: 0.5, price_change_percentage_24h: 12.34 },
      { id: 'c', name: 'Gamma', symbol: 'c', current_price: 10, price_change_percentage_24h: -6 },
    ]
    expect(describeMovers(rows)).toBe(
      'Top gainers in the top 100 today: Beta up 12.3% at $0.5, Alpha up 4.0% at $2.00, Gamma down 6.0% at $10.00.',
    )
    expect(describeMovers(rows, 'down')).toMatch(/^Biggest losers in the top 100 today: Gamma down 6.0%/)
    expect(describeTrending([{ name: 'Pepe', symbol: 'PEPE', change24hPct: 3 }])).toBe(
      'Trending on CoinGecko right now: Pepe (up 3.0%).',
    )
    expect(describeHistory('Solana', 7, [100, 90, 110])).toBe(
      'Solana is up 10.0% this week, from $100.00 to $110.00. Range $90.00 to $110.00.',
    )
    expect(describeCompare(rows.slice(0, 2))).toMatch(/Beta is ahead today/)
    expect(describePrice('SKR', rows[1])).toBe('SKR is trading at $0.5, up 12.3% in 24 hours.')
    expect(describePrice('SKR', null)).toMatch(/couldn't/)
  })
})

describe('Ask fix: chips', () => {
  const base = { me: A, circles: [demo], names: { [B]: 'Demo2' }, now }
  it('mixes groups, with at most one personal chip', () => {
    const chips = suggestionChips({ ...base, turn: 0 })
    expect(chips.length).toBeGreaterThanOrEqual(3)
    expect(chips.length).toBeLessThanOrEqual(4)
    expect(chips.filter((c) => c.group === 'personal').length).toBeLessThanOrEqual(1)
    const groups = new Set(chips.map((c) => c.group))
    expect(groups.has('market')).toBe(true)
    expect(groups.has('seeker')).toBe(true)
    expect(groups.has('action')).toBe(true)
  })
  it('rotates after each reply and hides the chip just asked', () => {
    const first = suggestionChips({ ...base, turn: 0 })
    const asked = first.find((c) => c.group === 'market')!
    const next = suggestionChips({ ...base, turn: 1, recent: [asked.prompt] })
    expect(next.some((c) => c.prompt === asked.prompt)).toBe(false)
    expect(next.map((c) => c.label)).not.toEqual(first.map((c) => c.label))
    const labels = new Set<string>()
    for (let t = 0; t < 6; t++) suggestionChips({ ...base, turn: t }).forEach((c) => labels.add(c.label))
    expect(labels.size).toBeGreaterThanOrEqual(10)
  })
  it('works with no wallet, and Seeker chips are only questions', () => {
    const chips = suggestionChips({ me: null, circles: [], turn: 2 })
    expect(chips.length).toBeGreaterThanOrEqual(3)
    expect(chips.some((c) => c.group === 'personal')).toBe(false)
    for (const s of SEEKER_CHIPS) expect(s.intent).toBeUndefined()
    for (const s of [...MARKET_CHIPS, ...SEEKER_CHIPS]) expect(detectMarketQuestion(s.prompt)).not.toBeNull()
    for (const s of ACTION_CHIPS) expect(!!s.intent || !!s.reply).toBe(true)
  })
})

describe('Ask fix: owed chip follows a share signed moments ago', () => {
  it('hides "You owe" right after paying on this phone', () => {
    const c = makeCircle({ id: 'demo000001', name: 'Demo', startDate: '2026-12-13', members: [B, A], amountUsd: 0.1 })
    const base = { me: A, circles: [c], names: { [B]: 'Demo2' }, now }
    expect(suggestionChips(base)[0].label).toBe('You owe Demo2 $0.10')
    const marks = [{ circleId: c.id, round: 1, payer: A, signature: 'sig', at: now.getTime() - 1000 }]
    expect(suggestionChips({ ...base, paidMarks: marks }).some((x) => x.label.startsWith('You owe'))).toBe(false)
  })
})
