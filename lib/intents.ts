/** Rule-based voice/typed intent parser. No LLM, no network. */
import type { Cadence } from './circle/types'
export type Intent =
  | { type: 'wallet_worth' }
  | { type: 'price'; token: string }
  | { type: 'circle_payout'; circle?: string }
  | { type: 'pay_circle'; circle?: string; token?: string }
  | { type: 'send'; amount: number; token: string; to: string }
  | { type: 'help' }
  | { type: 'unknown'; text: string }
  // Ask (AI) actions, round 13. Each one shows a confirm card before anything happens.
  | { type: 'navigate'; screen: string; circle?: string }
  | { type: 'create_circle'; name: string; amountUsd: number; cadence: Cadence }
  | { type: 'move_to_teza8'; token: 'SOL' | 'USDC'; amount?: number }
  | { type: 'start_prediction'; circle?: string; asset?: 'btc' | 'sol'; duration?: string; guessUsd?: number }
  | { type: 'join_prediction'; circle?: string; guessUsd?: number }

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
  thousand: 1000,
  a: 1,
  an: 1,
}

/** "twenty five" -> 25, "one hundred" -> 100, "2.5" -> 2.5, "1,000" -> 1000 */
export function parseAmount(text: string): number | null {
  const t = text.trim().toLowerCase().replace(/,/g, '')
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t)
  const words = t.split(/[\s-]+/).filter((w) => w && w !== 'and')
  if (!words.length) return null
  let total = 0
  let current = 0
  for (const w of words) {
    if (/^\d+(\.\d+)?$/.test(w)) {
      current += Number(w)
      continue
    }
    const v = NUMBER_WORDS[w]
    if (v === undefined) return null
    if (v === 100) current = (current || 1) * 100
    else if (v === 1000) {
      total += (current || 1) * 1000
      current = 0
    } else current += v
  }
  return total + current
}

const TOKEN_ALIASES: Record<string, string> = {
  sol: 'SOL',
  solana: 'SOL',
  solona: 'SOL',
  usdc: 'USDC',
  'usd c': 'USDC',
  'u s d c': 'USDC',
  'usd coin': 'USDC',
  skr: 'SKR',
  seeker: 'SKR',
  'seeker token': 'SKR',
  bitcoin: 'BTC',
  btc: 'BTC',
  ethereum: 'ETH',
  eth: 'ETH',
  ether: 'ETH',
  bonk: 'BONK',
  jup: 'JUP',
  jupiter: 'JUP',
  usdt: 'USDT',
  tether: 'USDT',
  litecoin: 'LTC',
  ltc: 'LTC',
  cbbtc: 'cbBTC',
  wheth: 'whETH',
}

export function normalizeToken(raw: string): string {
  const t = raw
    .trim()
    .toLowerCase()
    .replace(/[?.!,]+$/, '')
    .replace(/^\$/, '')
  return TOKEN_ALIASES[t] ?? t.toUpperCase()
}

function clean(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[?!.,]+(\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function parseIntent(input: string): Intent {
  const raw = input.trim()
  const t = clean(raw)
  if (!t) return { type: 'unknown', text: raw }

  if (/^(help|what can you do|commands)$/.test(t)) return { type: 'help' }

  // send N <token> to <name>
  const send =
    /^(?:please )?(?:send|transfer|pay) (.+?) (usdc|usd c|u s d c|usd coin|usdt|tether|dollars?|bucks|sol|solana|skr|btc|bitcoin|cbbtc|eth|ether|ethereum|wheth)(?: to) (.+)$/.exec(
      t,
    )
  if (send) {
    const amount = parseAmount(send[1].replace(/^\$/, ''))
    if (amount !== null && amount > 0) {
      const tokenRaw = send[2]
      const token = /dollar|buck/.test(tokenRaw) ? 'USDC' : normalizeToken(tokenRaw)
      return { type: 'send', amount, token, to: send[3].trim() }
    }
  }

  // pay my circle / contribute to <name> circle
  const pay =
    /^(?:please )?(?:pay|contribute(?: to)?|send (?:my )?contribution(?: to)?) (?:my |the )?(.*?)\s*circle(?: (?:in|with|using) (.+))?$/.exec(
      t,
    )
  if (pay) {
    const out: Intent = { type: 'pay_circle' }
    if (pay[1]) out.circle = pay[1].trim()
    if (pay[2]) out.token = normalizeToken(pay[2])
    return out
  }
  if (/^(?:pay|make) my (?:circle )?(?:contribution|payment)$/.test(t)) return { type: 'pay_circle' }

  // when is my circle payout / when do I collect
  if (
    /(when|what day).*(payout|collect|my turn|get paid|receive)/.test(t) ||
    /(next|my) (circle )?(payout|turn)/.test(t)
  ) {
    const m = /(?:my|the) (.+?) circle/.exec(t)
    return m && !/^(next)$/.test(m[1]) ? { type: 'circle_payout', circle: m[1] } : { type: 'circle_payout' }
  }

  // wallet worth
  if (
    /(how much|what).*(wallet|portfolio|balance|i have|am i worth|my worth)/.test(t) ||
    /^(wallet|portfolio|balance|net worth|my balance|wallet value)$/.test(t) ||
    /wallet worth|portfolio worth|worth of my wallet/.test(t)
  )
    return { type: 'wallet_worth' }

  // price of X
  const price =
    /(?:what(?:'s| is)? the )?price (?:of |for )?(?:the )?(.+?)(?: token| coin)?(?: now| today| right now)?$/.exec(t) ||
    /how much is (?:one |1 |a )?(.+?)(?: token| coin)?(?: worth)?(?: now| today| right now)?$/.exec(t) ||
    /^(.+?) price$/.exec(t)
  if (price && price[1] && !/my|wallet|portfolio/.test(price[1]))
    return { type: 'price', token: normalizeToken(price[1]) }

  return { type: 'unknown', text: raw }
}

/** Fuzzy contact match: exact, then startsWith, then contains. Case-insensitive. */
export function matchContact<T extends { name: string }>(query: string, contacts: T[]): T[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const exact = contacts.filter((c) => c.name.toLowerCase() === q)
  if (exact.length) return exact
  const starts = contacts.filter((c) => c.name.toLowerCase().startsWith(q))
  if (starts.length) return starts
  return contacts.filter((c) => c.name.toLowerCase().includes(q))
}
