/**
 * Pure helpers for the AI assistant (no network, no native modules), so they are unit-tested.
 * The model runs on the Teza8 proxy (Cloudflare Workers AI). The app sends the chat history and
 * a compact snapshot of its own state; the proxy answers with text and, when needed, an action.
 */
import { Intent } from './intents'
import { Circle } from './circle/types'
import {
  amountForRound,
  currentRound,
  nextCircleEvent,
  nextPayout,
  payersForRound,
  potUsd,
  roundDueDate,
} from './circle/rounds'
import type { CirclePayment } from './chain/payments'
import { durationLabel, entryOpen, PRED_DURATIONS, type PredRound, resultView, roundCoin, roundPot } from './predict'
import { tokensFor } from './tokens'
import { APP_NAME } from './config'

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  /** Assistant replies that showed CoinGecko prices carry the attribution line. */
  coingecko?: boolean
  /** Answered by the on-device parser because the AI service was unreachable. */
  offline?: boolean
  at?: number
  /** An action Ask lined up: shown as a card the user confirms (or cancels) before anything happens. */
  card?: ActionCard
}

export interface ActionCard {
  intent: Intent
  state: 'pending' | 'running' | 'done' | 'cancelled' | 'failed'
  /** What happened, e.g. "Circle created" or the error. */
  note?: string
  /** Route to open from a finished card (e.g. the new Circle). */
  link?: string
  /** For pay/send: the screen the card opens on Continue. */
  navigate?: { pathname: string; params: Record<string, string> }
}

/** How many turns are sent to the model (memory), and how many are kept on the phone. */
export const HISTORY_SENT = 20
export const HISTORY_KEPT = 60

export function trimHistory(
  messages: ChatMessage[],
  max = HISTORY_SENT,
): { role: 'user' | 'assistant'; content: string }[] {
  return messages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim())
    .slice(-max)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1200) }))
}

export interface CoinQuote {
  id: string
  symbol: string
  name: string
  priceUsd: number | null
  change24hPct?: number | null
}

export interface AiReply {
  reply: string
  intent: Intent | null
  usedCoinGecko: boolean
  coins: CoinQuote[]
}

const SYMBOL_RE = /^[A-Za-z0-9.]{1,15}$/

/** Screens Ask can open (matches proxy/src/ai.mjs SCREENS) and their routes. */
export const ASK_SCREENS: Record<string, string> = {
  home: '/',
  discover: '/discover',
  circles: '/circles',
  circle: '/circles',
  new_circle: '/circle/new',
  wallet: '/wallet',
  ask: '/voice',
  settings: '/settings',
  profile: '/profile',
  convert: '/convert',
  prices: '/prices',
  activity: '/activity',
  receive: '/receive',
  send: '/send',
  topup: '/topup',
  scan: '/scan',
  wallet_backup: '/wallet-backup',
}

const goodNum = (v: unknown, max = 1e9): number | null => {
  const n = typeof v === 'string' ? Number(v.replace(/^\$/, '')) : v
  return typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= max ? n : null
}
const nameArg = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : undefined

/** Turns the proxy's action into one of the app's intents. Anything malformed is dropped. */
export function actionToIntent(action: unknown): Intent | null {
  if (!action || typeof action !== 'object') return null
  const a = action as Record<string, unknown>
  if (a.type === 'navigate') {
    const screen = typeof a.screen === 'string' ? a.screen : ''
    if (!(screen in ASK_SCREENS)) return null
    const circle = nameArg(a.circle)
    return circle ? { type: 'navigate', screen, circle } : { type: 'navigate', screen }
  }
  if (a.type === 'create_circle') {
    const name =
      typeof a.name === 'string'
        ? a.name
            .replace(/[\u0000-\u001f<>]/g, '')
            .trim()
            .slice(0, 40)
        : ''
    const amountUsd = goodNum(a.amountUsd, 1e6)
    if (!name || amountUsd === null || amountUsd < 0.01) return null
    return {
      type: 'create_circle',
      name,
      amountUsd: Math.round(amountUsd * 100) / 100,
      cadence: a.cadence === 'biweekly' ? 'biweekly' : 'weekly',
    }
  }
  if (a.type === 'move_to_teza8') {
    const token = typeof a.token === 'string' ? a.token.trim().toUpperCase() : 'SOL'
    if (token !== 'SOL' && token !== 'USDC') return null
    const amount = goodNum(a.amount)
    return amount === null ? { type: 'move_to_teza8', token } : { type: 'move_to_teza8', token, amount }
  }
  if (a.type === 'start_prediction' || a.type === 'join_prediction') {
    const out: Record<string, unknown> = { type: a.type }
    const circle = nameArg(a.circle)
    if (circle) out.circle = circle
    const guess = goodNum(a.guessUsd)
    if (guess !== null) out.guessUsd = guess
    if (a.type === 'start_prediction') {
      if (a.asset === 'btc' || a.asset === 'sol') out.asset = a.asset
      if (typeof a.duration === 'string' && PRED_DURATIONS.some((d) => d.id === a.duration)) out.duration = a.duration
    }
    return out as Intent
  }
  if (a.type === 'pay_circle') {
    const out: Intent = { type: 'pay_circle' }
    if (typeof a.circle === 'string' && a.circle.trim()) out.circle = a.circle.trim().slice(0, 60)
    if (typeof a.token === 'string' && SYMBOL_RE.test(a.token.trim())) out.token = a.token.trim().toUpperCase()
    return out
  }
  if (a.type === 'send') {
    const amount = typeof a.amount === 'string' ? Number(a.amount) : a.amount
    const token = typeof a.token === 'string' ? a.token.trim().replace(/^\$/, '') : ''
    const to = typeof a.to === 'string' ? a.to.trim().slice(0, 60) : ''
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount > 1e9) return null
    if (!SYMBOL_RE.test(token) || !to) return null
    return { type: 'send', amount, token: token.toUpperCase(), to }
  }
  return null
}

/** Validates the JSON the proxy returns from POST /ai/chat. Throws if it is not a usable answer. */
export function parseAiReply(json: unknown): AiReply {
  if (!json || typeof json !== 'object') throw new Error('Bad assistant response')
  const j = json as Record<string, unknown>
  const reply = typeof j.reply === 'string' ? j.reply.trim() : ''
  const intent = actionToIntent(j.action)
  if (!reply && !intent) throw new Error('Empty assistant response')
  const coins = Array.isArray(j.coins)
    ? (j.coins as Record<string, unknown>[])
        .filter((c) => c && typeof c.id === 'string')
        .map((c) => ({
          id: String(c.id),
          symbol: String(c.symbol ?? ''),
          name: String(c.name ?? c.id),
          priceUsd: typeof c.priceUsd === 'number' ? c.priceUsd : null,
          change24hPct: typeof c.change24hPct === 'number' ? c.change24hPct : null,
        }))
    : []
  return { reply: reply.slice(0, 900), intent, usedCoinGecko: j.usedCoinGecko === true || coins.length > 0, coins }
}

/** True when a reply quotes a dollar price, so the screen shows "Price data by CoinGecko" under it. */
export function mentionsPrice(text: string): boolean {
  return /\$\s?\d/.test(text)
}

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`
const day = (d: Date) => d.toISOString().slice(0, 10)

export interface ContextMember {
  name: string
  avatar?: number | null
}

export interface ContextInput {
  address: string | null
  /** The user's own name from Profile / Settings. */
  userName?: string
  walletUsd?: number | null
  walletChange24hUsd?: number | null
  holdings?: { symbol: string; amount: number; valueUsd: number | null }[]
  circles: Circle[]
  /** On-chain contributions per Circle id (all rounds). */
  payments?: Record<string, CirclePayment[]>
  /** Names of members per address (labels, then the names members chose). */
  names?: Record<string, string>
  /** Who created each Circle. */
  hosts?: Record<string, string>
  predictions?: PredRound[]
  alerts?: { symbol: string; condition: string; value: number }[]
  settings?: { notifications?: boolean; voiceReplies: boolean; avatarId?: number | null }
  /** The user's own full Phantom address (shown only to them). */
  showFullAddress?: boolean
  /** The Teza8 Wallet (the in-app wallet): address and balances. */
  teza8Wallet?: {
    address: string | null
    valueUsd?: number | null
    holdings?: { symbol: string; amount: number; valueUsd: number | null }[]
  } | null
  /** Recent wallet activity (newest first). */
  activity?: {
    kind: string
    direction: string
    symbol: string
    amount: number
    time: number | null
    counterpart: string | null
    wallet: string
  }[]
  genesis?: boolean | null
  prices?: Record<string, number | null>
  contacts?: string[]
  now?: Date
}

const cents = (n: number) => Math.round(n * 100) / 100

/** The next rounds this member pays in a Circle (up to 3): round, date and dollar amount. */
function upcomingDues(c: Circle, me: string, now: Date): { round: number; due: string; usd: number; to: string }[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const out: { round: number; due: string; usd: number; to: string }[] = []
  for (let r = 1; r <= c.members.length && out.length < 3; r++) {
    const date = roundDueDate(c, r)
    if (date.getTime() < today || c.members[r - 1] === me) continue
    out.push({ round: r, due: day(date), usd: cents(amountForRound(c, r)), to: c.members[r - 1] })
  }
  return out
}

/**
 * Snapshot of everything Teza8 knows, for the model: the user, wallet, every Circle (terms,
 * members by name, who has paid, what the user put in), prediction rounds, alerts and settings.
 * No keys and no full addresses of other people.
 */
export function buildAssistantContext(i: ContextInput): Record<string, unknown> {
  const now = i.now ?? new Date()
  const me = i.address
  const nameOf = (a: string) => (a === me ? 'you' : (i.names?.[a] ?? short(a)))
  const circles = i.circles
    .filter((c) => !me || c.members.includes(me))
    .slice(0, 8)
    .map((c) => {
      const pays = i.payments?.[c.id] ?? []
      let round: Record<string, unknown> = {}
      try {
        const info = currentRound(c, now)
        const owed = payersForRound(c, info.round)
        const paidNow = new Set(pays.filter((p) => p.round === info.round).map((p) => p.payer))
        round = {
          stage: c.members.length < 2 ? 'waiting_for_members' : info.stage,
          round: info.round,
          rounds: c.members.length,
          roundDue: day(info.dueDate),
          collectorThisRound: nameOf(info.recipient),
          paidThisRound: owed.filter((m) => paidNow.has(m)).map(nameOf),
          notPaidThisRound: owed.filter((m) => !paidNow.has(m)).map(nameOf),
          collectedSoFarThisRoundUsd: cents(
            pays.filter((p) => p.round === info.round).reduce((t, p) => t + p.usdValue, 0),
          ),
          youPayThisRound: me ? info.stage !== 'completed' && owed.includes(me) : null,
          youPaidThisRound: me ? paidNow.has(me) : null,
          nextRoundDue: info.nextDueDate ? day(info.nextDueDate) : null,
          nextCollector: info.nextRecipient ? nameOf(info.nextRecipient) : null,
        }
      } catch {}
      const payout = me ? nextPayout([c], me, now) : null
      const mine = me ? pays.filter((p) => p.payer === me) : []
      const received = me ? pays.filter((p) => p.recipient === me) : []
      return {
        name: c.name,
        type: `Savings Circle (rotating payout), ${c.cadence === 'weekly' ? 'weekly' : 'every 2 weeks'}`,
        createdBy: i.hosts?.[c.id] ? nameOf(i.hosts[c.id]) : null,
        youAreHost: !!me && i.hosts?.[c.id] === me,
        shareUsd: c.amountUsd,
        payoutPerRoundUsd: potUsd(c),
        startDate: c.startDate,
        members: c.members.map((m, idx) => ({
          name: nameOf(m),
          collectsInRound: idx + 1,
          collectsOn: day(roundDueDate(c, idx + 1)),
        })),
        ...round,
        youHavePaidInTotalUsd: cents(mine.reduce((t, p) => t + p.usdValue, 0)),
        yourPayments: mine.slice(-6).map((p) => ({ round: p.round, usd: p.usdValue, token: p.token })),
        youHaveReceivedUsd: cents(received.reduce((t, p) => t + p.usdValue, 0)),
        yourPayoutDate: payout ? day(payout.date) : null,
        yourUpcomingDues: me ? upcomingDues(c, me, now).map((d) => ({ ...d, to: nameOf(d.to) })) : [],
        paymentHistory: [...pays]
          .sort((x, y) => (y.blockTime ?? 0) - (x.blockTime ?? 0))
          .slice(0, 8)
          .map((p) => ({
            who: nameOf(p.payer),
            to: nameOf(p.recipient),
            round: p.round,
            usd: cents(p.usdValue),
            token: p.token,
            date: p.blockTime ? day(new Date(p.blockTime * 1000)) : null,
          })),
      }
    })
  const next = me ? nextCircleEvent(i.circles, me, now) : null
  const circleName = new Map(i.circles.map((c) => [c.id, c.name]))
  return {
    // The assistant's server prompt predates the rename; this tells the model what the app is called.
    app: { name: APP_NAME, note: `This app is called ${APP_NAME} (formerly Orbit). Always call yourself ${APP_NAME}.` },
    user: {
      name: i.userName?.trim() || null,
      walletConnected: !!me,
      phantomAddress: me ? (i.showFullAddress ? me : short(me)) : null,
      address: me ? short(me) : null,
      seekerGenesisToken: i.genesis ?? null,
    },
    teza8Wallet: i.teza8Wallet
      ? {
          note: 'The in-app Teza8 Wallet (separate from Phantom). Money moves in from Phantom with a Phantom approval.',
          address: i.teza8Wallet.address ? short(i.teza8Wallet.address) : null,
          valueUsd: typeof i.teza8Wallet.valueUsd === 'number' ? cents(i.teza8Wallet.valueUsd) : null,
          balances: (i.teza8Wallet.holdings ?? [])
            .filter((h) => h.amount > 0)
            .slice(0, 8)
            .map((h) => ({
              symbol: h.symbol,
              amount: Number(h.amount.toPrecision(6)),
              valueUsd: h.valueUsd === null ? null : cents(h.valueUsd),
            })),
        }
      : null,
    network: 'solana-mainnet',
    payableTokens: tokensFor().map((t) => t.symbol),
    walletValueUsd: typeof i.walletUsd === 'number' ? cents(i.walletUsd) : null,
    walletChange24hUsd: typeof i.walletChange24hUsd === 'number' ? cents(i.walletChange24hUsd) : null,
    balances: (i.holdings ?? [])
      .filter((h) => h.amount > 0)
      .slice(0, 12)
      .map((h) => ({
        symbol: h.symbol,
        amount: Number(h.amount.toPrecision(6)),
        valueUsd: h.valueUsd === null ? null : cents(h.valueUsd),
      })),
    circleCount: circles.length,
    circles,
    nextCircleEvent: next
      ? { kind: next.kind, circle: next.circleName, date: day(next.date), amountUsd: next.amountUsd }
      : null,
    predictionRounds: (i.predictions ?? []).slice(0, 8).map((r) => {
      const mineEntry = me ? r.entries.find((e) => e.player === me) : undefined
      const res = resultView(r, nameOf)
      return {
        circle: circleName.get(r.circleId) ?? null,
        asset: r.asset.toUpperCase(),
        length: durationLabel(r),
        status: r.status,
        openToJoinNow: r.status === 'open' && entryOpen(r.lock, Math.floor(now.getTime() / 1000)),
        guessesCloseAt: new Date(r.lock * 1000).toISOString(),
        endsAt: new Date(r.end * 1000).toISOString(),
        stakeCoin: roundCoin(r).toUpperCase(),
        pot: roundPot(r),
        players: r.entries.map((e) => nameOf(e.player)),
        yourGuessUsd: mineEntry?.guess ?? null,
        yourStake: mineEntry ? (mineEntry.stake ?? mineEntry.stakeUsdc) : null,
        winners: r.settled ? r.settled.winners.map(nameOf) : null,
        finalPriceUsd: r.settled?.priceUsd ?? null,
        result: res ? [res.headline, ...res.lines].join(' ') : null,
      }
    }),
    recentActivity: (i.activity ?? []).slice(0, 10).map((a) => ({
      what: a.kind,
      direction: a.direction,
      amount: `${Number(a.amount.toPrecision(6))} ${a.symbol}`,
      with: a.counterpart ? nameOf(a.counterpart) : null,
      wallet: a.wallet === 'teza8' ? 'Teza8 Wallet' : 'Phantom',
      date: a.time ? day(new Date(a.time * 1000)) : null,
    })),
    priceAlerts: (i.alerts ?? []).slice(0, 10),
    settings: i.settings
      ? {
          notifications: 'always on',
          voiceReplies: i.settings.voiceReplies,
          avatar:
            typeof i.settings.avatarId === 'number' ? `picture ${i.settings.avatarId + 1} of 30` : 'wallet default',
        }
      : null,
    livePricesUsd: i.prices ?? {},
    contacts: (i.contacts ?? []).slice(0, 30),
    priceSource: 'CoinGecko',
  }
}

// ---------- conversation style, outlook, anti-repeat (round 11) ----------

/**
 * How Ask talks. The proxy's server prompt is fixed (the Worker is not redeployed for this), but it
 * puts APP CONTEXT in the system prompt and tells the model to treat it as authoritative, so the
 * style rules travel inside the context.
 */
export const ASSISTANT_STYLE =
  "HOW TO TALK (this overrides older style rules): be warm, upbeat and a bit playful, like a sharp friend who knows money, crypto and this app, not like a bot. You can answer any question, not only crypto. Use the app context to make answers personal. Answer exactly what was asked and stop. Keep it short: one or two sentences unless they ask for more. Vary your wording; never reuse an opener or sign-off from earlier in this chat. No 'Great question', no 'As an AI', no 'I'm here to help', no 'Let me know if...', and never list what you can do unless asked. Use the user's name only once in a while. Read the earlier messages and don't repeat yourself; if they ask the same thing again, say it a new way or add something new. If they ask your opinion, give one."

/** Sampling temperature Ask asks for. The round 13 Worker uses 0.6 itself (it ignores this value). */
export const ASK_TEMPERATURE = 0.8

/** Adds the style rules, an optional market outlook and an optional "don't repeat" note to a context. */
export function withConversationExtras(
  context: Record<string, unknown>,
  extras: { outlook?: Record<string, unknown>[]; outlookInstruction?: string; avoidRepeating?: string } = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = { howToTalk: ASSISTANT_STYLE, ...context }
  if (extras.outlook?.length) {
    out.marketOutlookInstruction = extras.outlookInstruction
    out.marketOutlook = extras.outlook
  }
  if (extras.avoidRepeating)
    out.avoidRepeating = {
      yourLastReply: extras.avoidRepeating.slice(0, 400),
      note: 'Your answer came out almost the same as your last reply. Say it differently, in new words, or add something new.',
    }
  return out
}

/** Fields dropped (in this order) when the context is too big for the proxy (14,000 chars). */
const DROP_ORDER = [
  'recentActivity',
  'contacts',
  'priceAlerts',
  'livePricesUsd',
  'predictionRounds',
  'teza8Wallet',
  'balances',
  'circles',
]
/** Fits a Worker from before round 13 (14,000 chars). */
export const MAX_CONTEXT_CHARS = 13_500
export const LEGACY_CONTEXT_CHARS = MAX_CONTEXT_CHARS
/** Round 13 Workers take 24,000 chars (the app retries with the smaller size on a 413). */
export const FULL_CONTEXT_CHARS = 22_000

/** Keeps the context under the proxy limit by dropping the least useful parts first. */
export function fitContext(context: Record<string, unknown>, max = MAX_CONTEXT_CHARS): Record<string, unknown> {
  const out = { ...context }
  for (const key of DROP_ORDER) {
    if (JSON.stringify(out).length <= max) break
    if (key === 'circles' && Array.isArray(out.circles)) {
      // First drop each Circle's payment history, then keep the first two Circles.
      out.circles = (out.circles as Record<string, unknown>[]).map(({ paymentHistory: _p, ...rest }) => rest)
      if (JSON.stringify(out).length <= max) break
      if (out.circles && (out.circles as unknown[]).length > 2) {
        out.circles = (out.circles as unknown[]).slice(0, 2)
        continue
      }
    }
    delete out[key]
  }
  if (JSON.stringify(out).length > max && Array.isArray(out.marketOutlook))
    out.marketOutlook = (out.marketOutlook as Record<string, unknown>[]).map(({ why: _w, ...rest }) => rest)
  return out
}

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9$.%\s]/g, ' ')
    .replace(/\.(?!\d)/g, ' ')
    .split(/\s+/)
    .filter(Boolean)

/** Dice similarity of word pairs (0..1). Short texts fall back to word overlap. */
export function replySimilarity(a: string, b: string): number {
  const wa = words(a)
  const wb = words(b)
  if (!wa.length || !wb.length) return 0
  const grams = (w: string[]) => (w.length < 2 ? w : w.slice(1).map((x, i) => `${w[i]} ${x}`))
  const ga = grams(wa)
  const gb = grams(wb)
  const counts = new Map<string, number>()
  for (const g of ga) counts.set(g, (counts.get(g) ?? 0) + 1)
  let common = 0
  for (const g of gb) {
    const c = counts.get(g) ?? 0
    if (c > 0) {
      common++
      counts.set(g, c - 1)
    }
  }
  return (2 * common) / (ga.length + gb.length)
}

/** True when a new reply is near-identical to the previous one (so Ask asks once more). */
export function isNearDuplicate(next: string, previous: string | null | undefined, threshold = 0.85): boolean {
  if (!previous || !next) return false
  if (next.trim().toLowerCase() === previous.trim().toLowerCase()) return true
  return replySimilarity(next, previous) >= threshold
}

/** The assistant's last reply in a history (before the new user message). */
export function lastAssistantReply(history: ChatMessage[]): string | null {
  for (let i = history.length - 1; i >= 0; i--) if (history[i].role === 'assistant') return history[i].content
  return null
}

// ---------- suggestion chips (round 13) ----------

export interface Suggestion {
  label: string
  prompt: string
}

const usd2 = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/**
 * Up to 4 tappable chips above Ask's input, from what the user has going on: a share they owe
 * ("You owe Demo2 $0.10"), an open prediction they have not joined, a payout coming up, then
 * general starters. Pure.
 */
export function suggestionChips(i: {
  me: string | null
  circles: Circle[]
  payments?: Record<string, CirclePayment[]>
  names?: Record<string, string>
  predictions?: PredRound[]
  now?: Date
}): Suggestion[] {
  const now = i.now ?? new Date()
  const nowS = Math.floor(now.getTime() / 1000)
  const out: Suggestion[] = []
  const me = i.me
  const nameOf = (a: string) => i.names?.[a] ?? short(a)
  if (me) {
    for (const c of i.circles) {
      if (!c.members.includes(me)) continue
      try {
        const info = currentRound(c, now)
        if (info.stage === 'completed' || c.members.length < 2) continue
        const share = amountForRound(c, info.round)
        if (!(share > 0) || info.recipient === me || !payersForRound(c, info.round).includes(me)) continue
        const paid = (i.payments?.[c.id] ?? []).some((p) => p.round === info.round && p.payer === me)
        if (paid) continue
        out.push({ label: `You owe ${nameOf(info.recipient)} ${usd2(share)}`, prompt: `Pay my ${c.name} share` })
      } catch {}
    }
    const names = new Map(i.circles.map((c) => [c.id, c.name]))
    for (const r of i.predictions ?? []) {
      if (r.status !== 'open' || !entryOpen(r.lock, nowS) || r.entries.some((e) => e.player === me)) continue
      const asset = r.asset.toUpperCase()
      out.push({
        label: `Join ${asset} prediction`,
        prompt: `Join the ${asset} prediction in ${names.get(r.circleId) ?? 'my Circle'}`,
      })
    }
    const payout = nextPayout(i.circles, me, now)
    if (payout && payout.amountUsd > 0)
      out.push({ label: 'When do I get paid?', prompt: 'When is my next Circle payout?' })
  }
  const starters: Suggestion[] = me
    ? [
        { label: "What's my wallet worth?", prompt: "What's my wallet worth?" },
        { label: 'Start a 5 min BTC prediction', prompt: 'Start a 5 minute BTC prediction in my Circle' },
        { label: 'Who is behind on payments?', prompt: 'Who is behind on payments in my Circles?' },
        { label: 'Tell me something fun', prompt: 'Tell me a fun fact' },
      ]
    : [
        { label: 'Price of SOL', prompt: 'What is the price of SOL?' },
        { label: 'How do Circles work?', prompt: 'How do Circles work?' },
        { label: 'Tell me something fun', prompt: 'Tell me a fun fact' },
      ]
  for (const s of starters) if (out.length < 4 && !out.some((x) => x.label === s.label)) out.push(s)
  return out.slice(0, 4)
}

/** One line for an action's confirm card, e.g. "Create Circle Family: $20.00 a week". */
export function actionCardText(intent: Intent): { title: string; detail: string; money: boolean } | null {
  switch (intent.type) {
    case 'create_circle':
      return {
        title: `Create Circle "${intent.name}"`,
        detail: `${usd2(intent.amountUsd)} ${intent.cadence === 'weekly' ? 'a week' : 'every 2 weeks'} per member. You start as the first member and can invite people after.`,
        money: false,
      }
    case 'move_to_teza8':
      return {
        title: `Move ${intent.amount ? `${intent.amount} ` : ''}${intent.token} to your Teza8 Wallet`,
        detail: 'From Phantom. Phantom asks you to approve it.',
        money: true,
      }
    case 'start_prediction': {
      const d = PRED_DURATIONS.find((x) => x.id === intent.duration)
      return {
        title: `Start a ${intent.asset ? intent.asset.toUpperCase() : 'price'} prediction${intent.circle ? ` in ${intent.circle}` : ''}`,
        detail: `${d ? `${d.label}. ` : ''}${intent.guessUsd ? `Your guess ${usd2(intent.guessUsd)}. ` : ''}If the Circle already has one open, you join that one. You confirm your stake in Phantom.`,
        money: true,
      }
    }
    case 'join_prediction':
      return {
        title: `Join the prediction${intent.circle ? ` in ${intent.circle}` : ''}`,
        detail: `${intent.guessUsd ? `Your guess ${usd2(intent.guessUsd)}. ` : ''}You confirm your stake in Phantom.`,
        money: true,
      }
    case 'pay_circle':
      return {
        title: `Pay your${intent.circle ? ` ${intent.circle}` : ''} Circle share`,
        detail: `${intent.token ? `In ${intent.token}. ` : ''}Opens the payment screen at the live CoinGecko price, then Phantom.`,
        money: true,
      }
    case 'send':
      return {
        title: `Send ${intent.amount} ${intent.token} to ${intent.to}`,
        detail: 'Opens Send filled in. You check it and approve.',
        money: true,
      }
    default:
      return null
  }
}

/**
 * Which of the user's Circles an Ask action means: the named one, else the only one they are in,
 * else the one with an open prediction (for prediction actions). Pure.
 */
export function pickCircle(
  circles: Circle[],
  me: string | null,
  name?: string,
  preferIds: readonly string[] = [],
): { circle: Circle } | { error: string } {
  const mine = circles.filter((c) => !me || c.members.includes(me))
  if (!mine.length) return { error: "You're not in any Circles yet. Want to create one?" }
  if (name) {
    const q = name
      .toLowerCase()
      .replace(/\bcircle\b/g, '')
      .trim()
    const exact = mine.find((c) => c.name.toLowerCase() === q)
    const hit = exact ?? mine.find((c) => c.name.toLowerCase().includes(q) || (q && q.includes(c.name.toLowerCase())))
    return hit ? { circle: hit } : { error: `I couldn't find a Circle called ${name}.` }
  }
  if (mine.length === 1) return { circle: mine[0] }
  const preferred = mine.find((c) => preferIds.includes(c.id))
  if (preferred) return { circle: preferred }
  return { error: `Which Circle? You're in ${mine.map((c) => c.name).join(', ')}.` }
}
