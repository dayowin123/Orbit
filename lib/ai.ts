/**
 * Pure helpers for the AI assistant (no network, no native modules), so they are unit-tested.
 * The model runs on the Orbit proxy (Cloudflare Workers AI). The app sends the chat history and
 * a compact snapshot of its own state; the proxy answers with text and, when needed, an action.
 */
import { Intent } from './intents'
import { Circle } from './circle/types'
import { currentRound, nextCircleEvent, nextPayout, payersForRound, potUsd } from './circle/rounds'
import { NetworkId } from './config'
import { tokensFor } from './tokens'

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

export interface ContextInput {
  address: string | null
  network: NetworkId
  walletUsd?: number | null
  holdings?: { symbol: string; amount: number; valueUsd: number | null }[]
  circles: Circle[]
  prices?: Record<string, number | null>
  contacts?: string[]
  now?: Date
}

/** Compact snapshot of the app state for the model (no keys, no full member addresses). */
export function buildAssistantContext(i: ContextInput): Record<string, unknown> {
  const now = i.now ?? new Date()
  const me = i.address
  const circles = i.circles
    .filter((c) => !me || c.members.includes(me))
    .slice(0, 8)
    .map((c) => {
      let round: Record<string, unknown> = {}
      try {
        const info = currentRound(c, now)
        round = {
          stage: info.stage,
          round: info.round,
          rounds: c.members.length,
          roundDue: day(info.dueDate),
          collectorThisRound: me && info.recipient === me ? 'you' : short(info.recipient),
          youPayThisRound: me ? info.stage !== 'completed' && payersForRound(c, info.round).includes(me) : null,
          nextRoundDue: info.nextDueDate ? day(info.nextDueDate) : null,
        }
      } catch {}
      const payout = me ? nextPayout([c], me, now) : null
      return {
        name: c.name,
        network: c.network,
        shareUsd: c.amountUsd,
        potUsd: potUsd(c),
        cadence: c.cadence,
        members: c.members.length,
        ...round,
        yourPayoutDate: payout ? day(payout.date) : null,
      }
    })
  const next = me ? nextCircleEvent(i.circles, me, now) : null
  return {
    walletConnected: !!me,
    address: me ? short(me) : null,
    network: i.network,
    payableTokens: tokensFor(i.network).map((t) => t.symbol),
    walletValueUsd: typeof i.walletUsd === 'number' ? Math.round(i.walletUsd * 100) / 100 : null,
    balances: (i.holdings ?? [])
      .filter((h) => h.amount > 0)
      .slice(0, 12)
      .map((h) => ({
        symbol: h.symbol,
        amount: Number(h.amount.toPrecision(6)),
        valueUsd: h.valueUsd === null ? null : Math.round(h.valueUsd * 100) / 100,
      })),
    circles,
    nextCircleEvent: next
      ? { kind: next.kind, circle: next.circleName, date: day(next.date), amountUsd: next.amountUsd }
      : null,
    livePricesUsd: i.prices ?? {},
    contacts: (i.contacts ?? []).slice(0, 30),
    priceSource: 'CoinGecko',
  }
}
