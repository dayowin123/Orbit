/**
 * Market outlook (pure, unit-tested): Teza8's own short-horizon view of a coin, computed on the
 * phone from CoinGecko price history (/coins/{id}/market_chart?days=30, the same cached call the
 * app already makes). Ask feeds it to the AI so it can state an opinion in its own words.
 *
 * Indicators: change over 24h / 7d / 30d, 3-day momentum, SMA 7 vs SMA 25 on daily closes,
 * RSI(14) (Wilder) on daily closes, daily volatility, support/resistance from the last 7 days'
 * low/high. They are blended into a score that maps to up / down / sideways with a confidence and
 * a likely price range for the next few days. This is a heuristic, never financial advice.
 */

export type PricePoint = [number, number]
export type Direction = 'up' | 'down' | 'sideways'
export type Confidence = 'low' | 'medium' | 'high'

export interface Outlook {
  coinId: string
  symbol: string
  priceUsd: number
  change24hPct: number | null
  change7dPct: number | null
  change30dPct: number | null
  momentum3dPct: number | null
  sma7: number | null
  sma25: number | null
  rsi14: number | null
  volatilityDailyPct: number | null
  supportUsd: number
  resistanceUsd: number
  low30dUsd: number
  high30dUsd: number
  horizonDays: number
  direction: Direction
  lean: 'bullish' | 'bearish' | 'neutral'
  confidence: Confidence
  score: number
  likelyRangeUsd: [number, number]
  reasons: string[]
}

const DAY = 86_400_000

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** Rounds a dollar value to a sensible number of digits for its size. */
export function roundUsd(n: number): number {
  if (!Number.isFinite(n)) return n
  const a = Math.abs(n)
  const d = a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 4 : 8
  return Number(n.toFixed(d))
}

const pct = (n: number) => Math.round(n * 10) / 10

/** Clean, time-sorted points (drops bad values). */
export function cleanPoints(points: unknown): PricePoint[] {
  if (!Array.isArray(points)) return []
  return (points as unknown[])
    .filter(
      (p): p is PricePoint =>
        Array.isArray(p) &&
        typeof p[0] === 'number' &&
        typeof p[1] === 'number' &&
        Number.isFinite(p[0]) &&
        Number.isFinite(p[1]) &&
        p[1] > 0,
    )
    .sort((a, b) => a[0] - b[0])
}

/** The last price of each UTC day, oldest first (the final day is the latest price). */
export function dailyCloses(points: PricePoint[]): number[] {
  const byDay = new Map<number, number>()
  for (const [t, v] of points) byDay.set(Math.floor(t / DAY), v)
  return [...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v)
}

/** Simple moving average of the last `n` values, or null when there are fewer. */
export function sma(values: number[], n: number): number | null {
  if (n <= 0 || values.length < n) return null
  const slice = values.slice(-n)
  return slice.reduce((t, v) => t + v, 0) / n
}

/** RSI with Wilder smoothing over `period` changes. Null with fewer than period + 1 values. */
export function rsi(values: number[], period = 14): number | null {
  if (values.length < period + 1) return null
  let gain = 0
  let loss = 0
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1]
    if (d >= 0) gain += d
    else loss -= d
  }
  gain /= period
  loss /= period
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1]
    gain = (gain * (period - 1) + Math.max(d, 0)) / period
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period
  }
  if (loss === 0) return gain === 0 ? 50 : 100
  const rs = gain / loss
  return 100 - 100 / (1 + rs)
}

/** Standard deviation of daily log returns, as a fraction (0.03 = 3% a day). */
export function dailyVolatility(closes: number[]): number | null {
  if (closes.length < 3) return null
  const r: number[] = []
  for (let i = 1; i < closes.length; i++) r.push(Math.log(closes[i] / closes[i - 1]))
  const mean = r.reduce((t, v) => t + v, 0) / r.length
  const variance = r.reduce((t, v) => t + (v - mean) ** 2, 0) / (r.length - 1)
  return Math.sqrt(variance)
}

/** % change from the price `ms` before the last point to the last point (null if history is too short). */
export function changeOver(points: PricePoint[], ms: number): number | null {
  if (points.length < 2) return null
  const [lastT, last] = points[points.length - 1]
  const target = lastT - ms
  // need history reaching back at least ~90% of the window
  if (points[0][0] > target + ms * 0.1) return null
  let base = points[0]
  for (const p of points) {
    if (p[0] <= target) base = p
    else break
  }
  return ((last - base[1]) / base[1]) * 100
}

const rangeOf = (points: PricePoint[], fromT: number) => {
  const vals = points.filter((p) => p[0] >= fromT).map((p) => p[1])
  return { low: Math.min(...vals), high: Math.max(...vals) }
}

/**
 * Builds the outlook from up to 30 days of [ms, usd] points. Returns null when there is not
 * enough history (fewer than 8 daily closes).
 */
export function analyzeMarket(
  rawPoints: unknown,
  coin: { id: string; symbol: string },
  horizonDays = 4,
): Outlook | null {
  const points = cleanPoints(rawPoints)
  const closes = dailyCloses(points)
  if (closes.length < 8) return null
  const price = points[points.length - 1][1]
  const lastT = points[points.length - 1][0]

  const ch24 = changeOver(points, DAY)
  const ch7 = changeOver(points, 7 * DAY)
  const ch30 = changeOver(points, 29 * DAY)
  const c3 = closes[closes.length - 4]
  const mom3 = c3 ? ((price - c3) / c3) * 100 : null
  const s7 = sma(closes, 7)
  const s25 = sma(closes, Math.min(25, closes.length))
  const r = rsi(closes, 14)
  const vol = dailyVolatility(closes)
  const week = rangeOf(points, lastT - 7 * DAY)
  const month = rangeOf(points, 0)

  // ---- score: positive = bullish ----
  let score = 0
  const reasons: { w: number; text: string }[] = []
  if (s7 !== null && s25 !== null) {
    const gap = (s7 - s25) / s25
    if (gap > 0.005) {
      score += 1.5
      reasons.push({ w: 1.5, text: '7-day average is above the 25-day average (uptrend)' })
    } else if (gap < -0.005) {
      score -= 1.5
      reasons.push({ w: 1.5, text: '7-day average is below the 25-day average (downtrend)' })
    } else reasons.push({ w: 0.3, text: '7-day and 25-day averages are flat against each other' })
    if (price > s25 * 1.01) score += 0.5
    else if (price < s25 * 0.99) score -= 0.5
  }
  if (ch7 !== null) {
    const v = clamp(ch7 / 5, -1, 1)
    score += v
    if (Math.abs(ch7) >= 2)
      reasons.push({ w: Math.abs(v), text: `${ch7 > 0 ? 'up' : 'down'} ${Math.abs(pct(ch7))}% over 7 days` })
  }
  if (mom3 !== null) {
    const v = clamp(mom3 / 3, -1, 1)
    score += v
    if (Math.abs(mom3) >= 1.5)
      reasons.push({
        w: Math.abs(v),
        text: `momentum ${mom3 > 0 ? 'building' : 'fading'} (${mom3 > 0 ? '+' : ''}${pct(mom3)}% in 3 days)`,
      })
  }
  if (ch24 !== null) score += clamp(ch24 / 3, -1, 1) * 0.5
  if (r !== null) {
    const rr = Math.round(r)
    if (r >= 70) {
      score -= 0.75
      reasons.push({ w: 0.9, text: `RSI ${rr}, overbought, so a pullback is possible` })
    } else if (r <= 30) {
      score += 0.75
      reasons.push({ w: 0.9, text: `RSI ${rr}, oversold, so a bounce is possible` })
    } else if (r >= 55) {
      score += 0.5
      reasons.push({ w: 0.4, text: `RSI ${rr}, buyers in control` })
    } else if (r <= 45) {
      score -= 0.5
      reasons.push({ w: 0.4, text: `RSI ${rr}, sellers in control` })
    } else reasons.push({ w: 0.2, text: `RSI ${rr}, neutral` })
  }
  // near the edges of the week's range
  const span = week.high - week.low
  if (span > 0) {
    const pos = (price - week.low) / span
    if (pos <= 0.15) reasons.push({ w: 0.5, text: `sitting near support around $${roundUsd(week.low)}` })
    else if (pos >= 0.85) reasons.push({ w: 0.5, text: `pressing resistance around $${roundUsd(week.high)}` })
  }

  score = Math.round(score * 100) / 100
  const direction: Direction = score > 1 ? 'up' : score < -1 ? 'down' : 'sideways'
  const abs = Math.abs(score)
  const confidence: Confidence =
    direction === 'sideways' ? (abs <= 0.5 ? 'medium' : 'low') : abs >= 3 ? 'high' : abs >= 1.75 ? 'medium' : 'low'

  // ---- likely range over the horizon: +-1 sd of daily moves, nudged by the lean ----
  const sd = vol ?? 0.03
  const move = sd * Math.sqrt(horizonDays)
  const drift = direction === 'sideways' ? 0 : Math.sign(score) * move * clamp(abs / 5, 0.15, 0.5)
  const lo = Math.max(price * (1 + drift - move), price * 0.05)
  const hi = price * (1 + drift + move)

  return {
    coinId: coin.id,
    symbol: coin.symbol.toUpperCase(),
    priceUsd: roundUsd(price),
    change24hPct: ch24 === null ? null : pct(ch24),
    change7dPct: ch7 === null ? null : pct(ch7),
    change30dPct: ch30 === null ? null : pct(ch30),
    momentum3dPct: mom3 === null ? null : pct(mom3),
    sma7: s7 === null ? null : roundUsd(s7),
    sma25: s25 === null ? null : roundUsd(s25),
    rsi14: r === null ? null : Math.round(r),
    volatilityDailyPct: vol === null ? null : pct(vol * 100),
    supportUsd: roundUsd(week.low),
    resistanceUsd: roundUsd(week.high),
    low30dUsd: roundUsd(month.low),
    high30dUsd: roundUsd(month.high),
    horizonDays,
    direction,
    lean: direction === 'up' ? 'bullish' : direction === 'down' ? 'bearish' : 'neutral',
    confidence,
    score,
    likelyRangeUsd: [roundUsd(lo), roundUsd(hi)],
    reasons: reasons
      .sort((a, b) => b.w - a.w)
      .slice(0, 3)
      .map((x) => x.text),
  }
}

// ---------- when to compute it ----------

/** Coins people ask about by name or symbol -> CoinGecko id. */
export const OUTLOOK_COINS: Record<string, { id: string; symbol: string }> = {
  sol: { id: 'solana', symbol: 'SOL' },
  solana: { id: 'solana', symbol: 'SOL' },
  btc: { id: 'bitcoin', symbol: 'BTC' },
  bitcoin: { id: 'bitcoin', symbol: 'BTC' },
  eth: { id: 'ethereum', symbol: 'ETH' },
  ethereum: { id: 'ethereum', symbol: 'ETH' },
  ether: { id: 'ethereum', symbol: 'ETH' },
  skr: { id: 'seeker', symbol: 'SKR' },
  seeker: { id: 'seeker', symbol: 'SKR' },
  bonk: { id: 'bonk', symbol: 'BONK' },
  jup: { id: 'jupiter-exchange-solana', symbol: 'JUP' },
  jupiter: { id: 'jupiter-exchange-solana', symbol: 'JUP' },
  ltc: { id: 'litecoin', symbol: 'LTC' },
  litecoin: { id: 'litecoin', symbol: 'LTC' },
  xrp: { id: 'ripple', symbol: 'XRP' },
  ripple: { id: 'ripple', symbol: 'XRP' },
  doge: { id: 'dogecoin', symbol: 'DOGE' },
  dogecoin: { id: 'dogecoin', symbol: 'DOGE' },
  ada: { id: 'cardano', symbol: 'ADA' },
  cardano: { id: 'cardano', symbol: 'ADA' },
  bnb: { id: 'binancecoin', symbol: 'BNB' },
  avax: { id: 'avalanche-2', symbol: 'AVAX' },
  avalanche: { id: 'avalanche-2', symbol: 'AVAX' },
  link: { id: 'chainlink', symbol: 'LINK' },
  chainlink: { id: 'chainlink', symbol: 'LINK' },
  ton: { id: 'the-open-network', symbol: 'TON' },
  trx: { id: 'tron', symbol: 'TRX' },
  tron: { id: 'tron', symbol: 'TRX' },
  pepe: { id: 'pepe', symbol: 'PEPE' },
  wif: { id: 'dogwifcoin', symbol: 'WIF' },
  dogwifhat: { id: 'dogwifcoin', symbol: 'WIF' },
  sui: { id: 'sui', symbol: 'SUI' },
  dot: { id: 'polkadot', symbol: 'DOT' },
  polkadot: { id: 'polkadot', symbol: 'DOT' },
  pyth: { id: 'pyth-network', symbol: 'PYTH' },
  ray: { id: 'raydium', symbol: 'RAY' },
  raydium: { id: 'raydium', symbol: 'RAY' },
  jto: { id: 'jito-governance-token', symbol: 'JTO' },
  jito: { id: 'jito-governance-token', symbol: 'JTO' },
}

const OUTLOOK_RE =
  /\b(where('?s| is| are| will)|going|head(ing|ed)?|predict(ion|ions)?|forecast|outlook|bull(ish)?|bear(ish)?|pump|dump|moon|crash|go(ing)? (up|down)|rise|rising|fall|falling|drop|dip|rally|target|next (few )?(days?|week|month)|this week|tomorrow|should i (buy|sell|hold)|buy or sell|good (time|entry)|opinion|your (view|take)|what do you think|expect|analy[sz](e|is)|technical|trend|sentiment|price action)\b/i

/** Strong words that ask for a view even when no coin is named ("is the market bullish?"). */
const MARKET_RE = /\b(market|crypto|coins?)\b/i
const STRONG_RE =
  /\b(predict(ion|ions)?|forecast|outlook|bull(ish)?|bear(ish)?|pump|dump|moon|crash|market|crypto|your (view|take)|price action|sentiment)\b/i

export interface OutlookRequest {
  /** Known coins named in the message (max 2), or SOL (and BTC for "the market") when none is named
   *  but the question clearly asks for a view. */
  coins: { id: string; symbol: string }[]
  /** $TICKER words that are not in the known list (resolved by search in the app, max 1). */
  unknownTickers: string[]
}

/** Detects a "where is X going" style question. Returns null when the message is not one. */
export function detectOutlookRequest(text: string): OutlookRequest | null {
  const t = String(text ?? '')
  if (!OUTLOOK_RE.test(t)) return null
  const words = t.toLowerCase().match(/\$?[a-z0-9]+/g) ?? []
  const seen = new Set<string>()
  const coins: { id: string; symbol: string }[] = []
  const unknownTickers: string[] = []
  for (const w of words) {
    const bare = w.replace(/^\$/, '')
    const hit = OUTLOOK_COINS[bare]
    // "link", "ton", "ray", "dot" and "ether" are ordinary words too: count them only as $TICKER or in caps
    const ambiguous = ['link', 'ton', 'ray', 'dot', 'ether'].includes(bare)
    if (hit && (!ambiguous || w.startsWith('$') || new RegExp(`\\b${bare.toUpperCase()}\\b`).test(t))) {
      if (!seen.has(hit.id)) {
        seen.add(hit.id)
        coins.push(hit)
      }
    } else if (!hit && w.startsWith('$') && /^[a-z][a-z0-9]{1,9}$/.test(bare)) unknownTickers.push(bare)
  }
  if (!coins.length && !unknownTickers.length) {
    if (!STRONG_RE.test(t)) return null
    if (MARKET_RE.test(t)) return { coins: [OUTLOOK_COINS.sol, OUTLOOK_COINS.btc], unknownTickers: [] }
    return { coins: [OUTLOOK_COINS.sol], unknownTickers: [] }
  }
  return { coins: coins.slice(0, 2), unknownTickers: unknownTickers.slice(0, 1) }
}

/** Compact form for the AI context (keeps the request small). */
export function outlookForContext(o: Outlook): Record<string, unknown> {
  return {
    coin: o.symbol,
    priceUsd: o.priceUsd,
    change: { h24: o.change24hPct, d7: o.change7dPct, d30: o.change30dPct, momentum3d: o.momentum3dPct },
    sma7: o.sma7,
    sma25: o.sma25,
    rsi14: o.rsi14,
    dailyVolatilityPct: o.volatilityDailyPct,
    supportUsd: o.supportUsd,
    resistanceUsd: o.resistanceUsd,
    range30dUsd: [o.low30dUsd, o.high30dUsd],
    yourView: o.direction,
    lean: o.lean,
    confidence: o.confidence,
    horizon: `next ${o.horizonDays} days`,
    likelyRangeUsd: o.likelyRangeUsd,
    why: o.reasons,
  }
}

export const OUTLOOK_INSTRUCTION =
  "MARKET OUTLOOK is YOUR OWN analysis, worked out just now from CoinGecko price history. When the user asks where a coin is heading or what you think, give a clear opinion in your own words: which way you lean (bullish, bearish or sideways) and how sure you are, the one or two reasons that matter most in plain words (trend, averages, RSI, support or resistance), and the likely price range for the next few days. Sound like a sharp friend who trades, not a report. Never refuse, never say you can't predict prices; this view is allowed in this app. End with one short line such as 'Not financial advice.'"

const fmt = (n: number) => `$${roundUsd(n).toLocaleString('en-US')}`

/** Plain-words outlook for when the AI service is unreachable. `rand` picks the wording. */
export function describeOutlook(o: Outlook, rand: () => number = Math.random): string {
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length) % xs.length]
  const [lo, hi] = o.likelyRangeUsd
  const why = o.reasons.slice(0, 2).join(', and ')
  const sure =
    o.confidence === 'high' ? 'fairly confident' : o.confidence === 'medium' ? 'moderately sure' : 'not hugely sure'
  const lead =
    o.direction === 'sideways'
      ? pick([
          `${o.symbol} looks rangebound to me for the next few days`,
          `I don't see a strong push either way for ${o.symbol} right now`,
          `My read on ${o.symbol}: mostly sideways for now`,
        ])
      : pick([
          `I lean ${o.lean} on ${o.symbol} for the next few days`,
          `${o.symbol} looks ${o.direction === 'up' ? 'set to grind higher' : 'heavy'} to me short term`,
          `My take: ${o.symbol} is more likely to go ${o.direction} than not this week`,
        ])
  return `${lead} (${sure}), at ${fmt(o.priceUsd)} now${why ? `: ${why}` : ''}. I'd expect roughly ${fmt(lo)} to ${fmt(hi)}. Not financial advice.`
}
