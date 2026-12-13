/**
 * Ask's deterministic layer (pure, unit-tested). It decides when Ask may act at all, and answers the
 * common questions from data the app already has, so Ask still gives a real answer when the AI
 * service is down or returns a screen action instead of an answer.
 *
 * Rules (round 13 fix):
 * - Ask never opens a screen unless the user's own words ask to open, go to or show a place, and
 *   even then it shows an "Open ..." button the user taps.
 * - A question ("what", "who", "when", "how much") never lines up an action.
 * - "Opening that for you." and similar filler is never shown as an answer.
 *
 * The same gate runs in the Worker (proxy/src/ai.mjs userAskedFor / asksToOpen).
 */
import type { Intent } from './intents'

export function normText(text: string): string {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[?!.,;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const QUESTION_RE =
  /^(what|whats|what's|who|whos|who's|whom|whose|when|whens|how|hows|which|why|where|is|are|am|was|were|did|does|do|have|has|will|tell me|explain|any|anyone|anybody)\b/

/** Words for each screen Ask can open, longest first so "wallet backup" wins over "wallet". */
const SCREEN_WORDS: [RegExp, string][] = [
  [/\bwallet backup|back ?up\b/, 'wallet_backup'],
  [/\bnew circle\b/, 'new_circle'],
  [/\btop ?up\b/, 'topup'],
  [/\bcircles?\b/, 'circles'],
  [/\bwallet\b/, 'wallet'],
  [/\bhome\b/, 'home'],
  [/\bdiscover\b/, 'discover'],
  [/\bsettings?\b/, 'settings'],
  [/\bprofile\b/, 'profile'],
  [/\bconvert(er)?\b/, 'convert'],
  [/\bprices?\b/, 'prices'],
  [/\bactivity|history\b/, 'activity'],
  [/\breceive\b/, 'receive'],
  [/\bsend\b/, 'send'],
  [/\bscan(ner)?\b|\bqr\b/, 'scan'],
  [/\bask\b/, 'ask'],
]

/** True only when the user's own words ask to open a screen. */
export function asksToOpen(text: string): boolean {
  const t = normText(text)
  if (!t) return false
  if (/\b(open|go to|goto|go back to|take me|bring me|navigate|jump to|switch to|head to|launch)\b/.test(t)) return true
  if (/^(please )?(can you |could you )?show (me )?(the |my )?[a-z ]{2,24}( screen| page| tab)$/.test(t)) return true
  return /^(please )?(can you |could you )?show (me )?(the |my )?(home|discover|circles|wallet|settings|profile|convert|prices|activity|receive|send|top ?up|scan|wallet backup)$/.test(
    t,
  )
}

/** The screen an explicit "open X" names, or null. "open my Family circle" -> circle Family. */
export function parseOpenRequest(text: string): { screen: string; circle?: string } | null {
  if (!asksToOpen(text)) return null
  const t = normText(text)
  if (/\b(create|start|make|set ?up)\b/.test(t)) return null
  const named = /(?:open|go to|take me to|show me|show)\s+(?:my |the )?(.+?)\s+circle\b/.exec(t)
  if (named && !/^(my|the|a|new)$/.test(named[1]) && !/\bcircles\b/.test(t))
    return { screen: 'circle', circle: named[1] }
  for (const [re, screen] of SCREEN_WORDS) if (re.test(t)) return { screen }
  return null
}

const ACTION_OF: Record<string, string> = {
  pay_circle: 'pay_circle',
  send: 'send_token',
  navigate: 'navigate',
  create_circle: 'create_circle',
  move_to_teza8: 'move_to_teza8',
  start_prediction: 'start_prediction',
  join_prediction: 'join_prediction',
}

/**
 * Whether the user's last message explicitly asks for this action. Ask drops any action the model
 * picked that the user did not ask for, and answers in words instead.
 */
export function userAskedFor(intentType: string, text: string): boolean {
  const name = ACTION_OF[intentType] ?? intentType
  const t = normText(text)
  if (!t) return false
  if (name === 'navigate') return asksToOpen(t)
  if (QUESTION_RE.test(t)) return false
  switch (name) {
    case 'pay_circle':
      return /\b(pay|contribute|settle)\b/.test(t)
    case 'send_token':
      return /\b(send|transfer)\b/.test(t)
    case 'create_circle':
      return /\b(create|start|make|set ?up|setup|open|new|begin)\b.*\bcircles?\b/.test(t)
    case 'move_to_teza8':
      return /\b(move|transfer|top ?up|fund|deposit|put|load)\b/.test(t)
    case 'start_prediction':
      return (
        /\b(start|create|make|begin|run|kick off|set ?up|new|launch)\b.*\b(prediction|predict|round|bet|guess)/.test(
          t,
        ) || /^predict\b/.test(t)
      )
    case 'join_prediction':
      return /\b(join|enter|get in|hop in|play)\b/.test(t)
    default:
      return false
  }
}

/** Filler a model writes next to a screen action ("Opening that for you."): never a real answer. */
export function isPlaceholderReply(text: string | null | undefined): boolean {
  const t = String(text ?? '').trim()
  if (!t) return true
  return (
    /^(opening|i'?ll open|i will open|let me open|taking you|here you go|here it is|sure,? opening)\b/i.test(t) &&
    t.length < 80
  )
}

/** Keeps an AI action only when the user asked for it. */
export function gateIntent(intent: Intent | null, text: string): Intent | null {
  if (!intent) return null
  return userAskedFor(intent.type, text) ? intent : null
}

// ---------- local answers from the app's own data ----------

const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export type LocalKind =
  'wallet_worth' | 'behind' | 'next_payout' | 'next_due' | 'circle_count' | 'username' | 'open_predictions'

/** Which common question this is, or null. */
export function detectLocalQuestion(text: string): LocalKind | null {
  const t = normText(text)
  if (!t) return null
  if (/\b(my name|who am i|what do you call me|my username)\b/.test(t)) return 'username'
  if (/\bhow many circles\b|\bcircles? (am i|i'm) in\b|\bmy circles count\b/.test(t)) return 'circle_count'
  if (
    /\b(open|live|running|active)\b.*\bpredictions?\b|\bpredictions?\b.*\b(open|live|running|to join)\b|\bany predictions?\b/.test(
      t,
    ) &&
    !/\b(start|create|make|join)\b/.test(t)
  )
    return 'open_predictions'
  if (/\b(behind|owes|owe me|owing|hasn't paid|has not paid|not paid|unpaid|late)\b/.test(t)) return 'behind'
  if (
    /\b(do i owe|what do i owe|i owe|my next (due|payment)|next due|when do i pay|when is my (next )?payment)\b/.test(t)
  )
    return 'next_due'
  if (/\b(payout|get paid|my turn|do i collect|i collect|receive my)\b/.test(t)) return 'next_payout'
  if (
    /\b(wallets?|portfolio|balance|net worth)\b/.test(t) &&
    /\b(worth|how much|value|balance|total|have|in)\b/.test(t) &&
    !/\b(move|send|transfer|top ?up|open|go to)\b/.test(t)
  )
    return 'wallet_worth'
  return null
}

type Ctx = Record<string, any>

/**
 * Answers a common question from the assistant context (buildAssistantContext output). Returns
 * null when the question is not one of the common ones.
 */
export function localAnswer(text: string, ctx: Ctx): string | null {
  const kind = detectLocalQuestion(text)
  if (!kind) return null
  const circles: Ctx[] = Array.isArray(ctx?.circles) ? ctx.circles : []
  const connected = !!ctx?.user?.walletConnected
  const noCircles = "You're not in any Circles yet. Want to create one?"
  switch (kind) {
    case 'username': {
      const n = ctx?.user?.name
      return n ? `You're ${n}.` : "You haven't set a name yet. Add one in Settings and I'll use it."
    }
    case 'wallet_worth': {
      if (!connected) return "Your Phantom wallet isn't connected yet. Connect it on Home and I'll add it up."
      const p = typeof ctx.walletValueUsd === 'number' ? ctx.walletValueUsd : null
      const w = typeof ctx.teza8Wallet?.valueUsd === 'number' ? ctx.teza8Wallet.valueUsd : null
      if (p === null && w === null) return 'Your balances are still loading. Give it a second and ask again.'
      const parts: string[] = []
      if (p !== null) parts.push(`${money(p)} in Phantom`)
      if (w !== null) parts.push(`${money(w)} in your Teza8 Wallet`)
      const total = (p ?? 0) + (w ?? 0)
      return parts.length > 1
        ? `Together your wallets hold ${money(total)}: ${parts.join(' and ')}.`
        : `Your wallet holds ${money(total)} (${parts[0]}).`
    }
    case 'behind': {
      if (!circles.length) return noCircles
      const rows = circles
        .filter((c) => Array.isArray(c.notPaidThisRound) && c.notPaidThisRound.length && c.stage !== 'completed')
        .map((c) => `${c.name}: ${c.notPaidThisRound.join(', ')}`)
      return rows.length ? `Still to pay this round. ${rows.join('. ')}.` : 'Everyone is paid up this round.'
    }
    case 'next_payout': {
      if (!connected) return 'Connect your wallet on Home so I know which turn is yours.'
      if (!circles.length) return noCircles
      const next = circles
        .filter((c) => c.yourPayoutDate)
        .sort((a, b) => String(a.yourPayoutDate).localeCompare(String(b.yourPayoutDate)))[0]
      if (!next) return 'No payout coming up. Your turns in these Circles have passed.'
      return `Your next payout is ${money(Number(next.payoutPerRoundUsd) || 0)} from ${next.name} on ${next.yourPayoutDate}.`
    }
    case 'next_due': {
      if (!connected) return 'Connect your wallet on Home so I can check what you owe.'
      if (!circles.length) return noCircles
      const now = circles.filter((c) => c.youPayThisRound && !c.youPaidThisRound)
      if (now.length)
        return `You owe ${now.map((c) => `${money(Number(c.shareUsd) || 0)} to ${c.name}, due ${c.roundDue}`).join(', and ')}.`
      const dues = circles
        .flatMap((c) =>
          (Array.isArray(c.yourUpcomingDues) ? c.yourUpcomingDues : []).map((d: Ctx): Ctx => ({ ...d, name: c.name })),
        )
        .sort((a, b) => String(a.due).localeCompare(String(b.due)))
      if (!dues.length) return "You're all paid up. Nothing due."
      const d = dues[0]
      return `You're paid up for now. Next: ${money(Number(d.usd) || 0)} in ${d.name} on ${d.due}.`
    }
    case 'circle_count':
      return circles.length
        ? `You're in ${circles.length} Circle${circles.length === 1 ? '' : 's'}: ${circles.map((c) => c.name).join(', ')}.`
        : noCircles
    case 'open_predictions': {
      const open: Ctx[] = (Array.isArray(ctx?.predictionRounds) ? ctx.predictionRounds : []).filter(
        (r: Ctx) => r.status === 'open',
      )
      if (!open.length) return 'No predictions are open right now. Want to start a 5 minute one?'
      return open
        .map(
          (r) =>
            `${r.asset} in ${r.circle ?? 'a Circle'}, ${r.players?.length ?? 0} in${r.yourGuessUsd ? `, your guess ${money(r.yourGuessUsd)}` : r.openToJoinNow ? ', still open to join' : ', guesses closed'}`,
        )
        .join('. ')
        .concat('.')
    }
  }
}

// ---------- market and Seeker questions (answered with CoinGecko data) ----------

export type MarketQuestion =
  | { kind: 'top_gainers' }
  | { kind: 'top_losers' }
  | { kind: 'trending' }
  | { kind: 'history'; id: string; label: string; days: number }
  | { kind: 'compare'; ids: string[] }
  | { kind: 'price'; id: string; label: string }
  | { kind: 'seeker_phone' }

const COINS: [RegExp, string, string][] = [
  [/\b(btc|bitcoin)\b/, 'bitcoin', 'Bitcoin'],
  [/\b(eth|ethereum|ether)\b/, 'ethereum', 'Ethereum'],
  [/\b(sol|solana)\b/, 'solana', 'Solana'],
  [/\b(skr|seeker token)\b/, 'seeker', 'SKR'],
  [/\b(usdc)\b/, 'usd-coin', 'USDC'],
  [/\b(usdt|tether)\b/, 'tether', 'USDT'],
  [/\b(bonk)\b/, 'bonk', 'BONK'],
  [/\b(jup|jupiter)\b/, 'jupiter-exchange-solana', 'Jupiter'],
  [/\b(ltc|litecoin)\b/, 'litecoin', 'Litecoin'],
]

function coinsIn(t: string): { id: string; label: string }[] {
  const out: { id: string; label: string; at: number }[] = []
  for (const [re, id, label] of COINS) {
    const m = re.exec(t)
    if (m) out.push({ id, label, at: m.index })
  }
  return out.sort((a, b) => a.at - b.at).map(({ id, label }) => ({ id, label }))
}

/** A market or Seeker question Ask can answer from CoinGecko, or null. */
export function detectMarketQuestion(text: string): MarketQuestion | null {
  const t = normText(text)
  if (!t || /\b(my|i)\b.*\b(wallet|balance|portfolio)\b/.test(t)) return null
  if (
    /\b(seeker|solana mobile)\b.*\b(phone|device)\b|\bwhat is (the )?seeker\b|\bwhat's (the )?seeker\b/.test(t) &&
    !/\b(price|trading|worth|cost of skr)\b/.test(t)
  )
    return { kind: 'seeker_phone' }
  if (/\b(top|biggest|best) (gainers?|movers?)\b|\bgainers?\b|\bwhat'?s pumping\b/.test(t))
    return { kind: 'top_gainers' }
  if (/\b(top|biggest) losers?\b|\blosers?\b|\bwhat'?s dumping\b/.test(t)) return { kind: 'top_losers' }
  if (/\btrending\b/.test(t)) return { kind: 'trending' }
  const coins = coinsIn(t)
  if (coins.length >= 2 && /\b(vs|versus|compared?|or|against|and)\b/.test(t))
    return { kind: 'compare', ids: coins.slice(0, 3).map((c) => c.id) }
  if (!coins.length) return null
  const c = coins[0]
  if (/\b(this|last|past) (week|month)\b|\bweekly\b|\b(7|30) days?\b|\bdoing\b|\bperform/.test(t)) {
    const days = /\bmonth|30 days?\b/.test(t) ? 30 : 7
    return { kind: 'history', id: c.id, label: c.label, days }
  }
  if (/\b(price|trading|worth|cost|at|how much is|value)\b/.test(t)) return { kind: 'price', id: c.id, label: c.label }
  return null
}

const price = (n: number) => (n >= 1 ? money(n) : `$${n.toPrecision(3).replace(/0+$/, '').replace(/\.$/, '')}`)
const pct = (n: number) => `${n >= 0 ? 'up' : 'down'} ${Math.abs(n).toFixed(1)}%`

export const SEEKER_ANSWER =
  "Seeker is Solana Mobile's second phone, the follow-up to the Saga. It's an Android phone built for Solana, with a built-in Seed Vault for keys and the Solana dApp Store. SKR is the Solana Mobile ecosystem token, and you can ask me what it's trading at."

export interface MarketRowLite {
  id: string
  name: string
  symbol: string
  current_price: number | null
  price_change_percentage_24h: number | null
}

/** "Top gainers today" from a /coins/markets page (top 100 by market cap). */
export function describeMovers(rows: MarketRowLite[], dir: 'up' | 'down' = 'up', n = 3): string {
  const good = rows.filter(
    (r) => typeof r.price_change_percentage_24h === 'number' && typeof r.current_price === 'number',
  )
  if (!good.length) return "I couldn't get today's movers from CoinGecko right now."
  const sorted = [...good].sort((a, b) =>
    dir === 'up'
      ? b.price_change_percentage_24h! - a.price_change_percentage_24h!
      : a.price_change_percentage_24h! - b.price_change_percentage_24h!,
  )
  const top = sorted
    .slice(0, n)
    .map((r) => `${r.name} ${pct(r.price_change_percentage_24h!)} at ${price(r.current_price!)}`)
  return `${dir === 'up' ? 'Top gainers' : 'Biggest losers'} in the top 100 today: ${top.join(', ')}.`
}

export function describeTrending(coins: { name: string; symbol: string; change24hPct?: number | null }[]): string {
  if (!coins.length) return "CoinGecko's trending list didn't load. Try again in a minute."
  const top = coins
    .slice(0, 5)
    .map((c) => (typeof c.change24hPct === 'number' ? `${c.name} (${pct(c.change24hPct)})` : c.name))
  return `Trending on CoinGecko right now: ${top.join(', ')}.`
}

export function describeHistory(label: string, days: number, prices: number[]): string {
  const p = prices.filter((x) => typeof x === 'number' && Number.isFinite(x))
  if (p.length < 2) return `I couldn't get ${label}'s price history right now.`
  const start = p[0]
  const end = p[p.length - 1]
  const change = ((end - start) / start) * 100
  const span = days === 7 ? 'this week' : `the last ${days} days`
  return `${label} is ${pct(change)} ${span}, from ${price(start)} to ${price(end)}. Range ${price(Math.min(...p))} to ${price(Math.max(...p))}.`
}

export function describeCompare(rows: MarketRowLite[]): string {
  const good = rows.filter((r) => typeof r.current_price === 'number')
  if (good.length < 2) return "I couldn't get both prices from CoinGecko right now."
  const parts = good.map(
    (r) =>
      `${r.name} ${price(r.current_price!)}${typeof r.price_change_percentage_24h === 'number' ? `, ${pct(r.price_change_percentage_24h)}` : ''}`,
  )
  const ranked = good.filter((r) => typeof r.price_change_percentage_24h === 'number')
  const lead =
    ranked.length >= 2
      ? ` ${[...ranked].sort((a, b) => b.price_change_percentage_24h! - a.price_change_percentage_24h!)[0].name} is ahead today.`
      : ''
  return `Today: ${parts.join('; ')}.${lead}`
}

export function describePrice(label: string, row: MarketRowLite | null): string {
  if (!row || typeof row.current_price !== 'number') return `I couldn't get a price for ${label} right now.`
  const ch =
    typeof row.price_change_percentage_24h === 'number' ? `, ${pct(row.price_change_percentage_24h)} in 24 hours` : ''
  return `${label} is trading at ${price(row.current_price)}${ch}.`
}
