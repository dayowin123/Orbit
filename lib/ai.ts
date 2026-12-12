/**
 * Pure helpers for the AI assistant (no network, no native modules), so they are unit-tested.
 * The model runs on the Teza8 proxy (Cloudflare Workers AI). The app sends the chat history and
 * a compact snapshot of its own state; the proxy answers with text and, when needed, an action.
 */
import { Intent } from './intents'
import { Circle } from './circle/types'
import { currentRound, nextCircleEvent, nextPayout, payersForRound, potUsd, roundDueDate } from './circle/rounds'
import type { CirclePayment } from './chain/payments'
import type { PredRound } from './predict'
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

/** Turns the proxy's action into one of the app's intents. Anything malformed is dropped. */
export function actionToIntent(action: unknown): Intent | null {
  if (!action || typeof action !== 'object') return null
  const a = action as Record<string, unknown>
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
  settings?: { notifications: boolean; voiceReplies: boolean; avatarId?: number | null }
  genesis?: boolean | null
  prices?: Record<string, number | null>
  contacts?: string[]
  now?: Date
}

const cents = (n: number) => Math.round(n * 100) / 100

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
      address: me ? short(me) : null,
      seekerGenesisToken: i.genesis ?? null,
    },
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
    predictionRounds: (i.predictions ?? []).slice(0, 6).map((r) => ({
      circle: circleName.get(r.circleId) ?? null,
      asset: r.asset.toUpperCase(),
      status: r.status,
      guessesCloseAt: new Date(r.lock * 1000).toISOString(),
      endsAt: new Date(r.end * 1000).toISOString(),
      prizeUsdc: r.potUsdc,
      players: r.entries.length,
      yourGuessUsd: me ? (r.entries.find((e) => e.player === me)?.guess ?? null) : null,
      yourStakeUsdc: me ? (r.entries.find((e) => e.player === me)?.stakeUsdc ?? null) : null,
      winners: r.settled ? r.settled.winners.map(nameOf) : null,
      finalPriceUsd: r.settled?.priceUsd ?? null,
    })),
    priceAlerts: (i.alerts ?? []).slice(0, 10),
    settings: i.settings
      ? {
          notifications: i.settings.notifications,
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
  "HOW TO TALK (this overrides older style rules): talk like a sharp, relaxed friend who knows crypto and this app, not like a bot. Answer exactly what was asked and stop. Keep it short: one or two sentences unless they ask for more. Vary your wording; never reuse an opener or sign-off from earlier in this chat. No 'Great question', no 'As an AI', no 'I'm here to help', no 'Let me know if...', and never list what you can do unless asked. Use the user's name only once in a while. Read the earlier messages and don't repeat yourself; if they ask the same thing again, say it a new way or add something new. If they ask your opinion, give one."

/** Sampling temperature Ask asks for. The current proxy ignores it (see README round 11 note). */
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
const DROP_ORDER = ['contacts', 'priceAlerts', 'livePricesUsd', 'predictionRounds', 'balances', 'circles']
export const MAX_CONTEXT_CHARS = 13_500

/** Keeps the context under the proxy limit by dropping the least useful parts first. */
export function fitContext(context: Record<string, unknown>, max = MAX_CONTEXT_CHARS): Record<string, unknown> {
  const out = { ...context }
  for (const key of DROP_ORDER) {
    if (JSON.stringify(out).length <= max) break
    if (key === 'circles' && Array.isArray(out.circles) && out.circles.length > 2) {
      out.circles = (out.circles as unknown[]).slice(0, 2)
      continue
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
