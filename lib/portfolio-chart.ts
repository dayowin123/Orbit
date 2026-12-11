/**
 * Wallet value line for the Home card (pure, unit-tested). Built honestly from what the wallet holds
 * now and CoinGecko's real 7-day hourly prices (/coins/markets sparkline_in_7d) for each coin:
 * value[t] = sum(amount × price[t]). Coins CoinGecko has no 7-day line for (long-tail mints) are
 * held at today's value, so they add a flat amount and never invent a move. When no holding has a
 * line, there is no chart (null) rather than a made-up one.
 */

export type ChartRange = '24h' | '7d'

export interface ChartHolding {
  coinId: string | null
  amount: number
  valueUsd: number | null
}

export interface PortfolioLine {
  values: number[]
  /** first → last change over the range, in dollars and percent */
  changeUsd: number
  changePct: number | null
  /** share (0..1) of today's value that comes from coins with a real price line */
  covered: number
}

/** CoinGecko's 7-day sparkline is hourly: the last 24 points (plus the one before) are the last day. */
const POINTS_24H = 25

export function portfolioLine(
  holdings: ChartHolding[],
  sparks: Record<string, number[] | undefined>,
  range: ChartRange = '7d',
): PortfolioLine | null {
  const lines: { amount: number; prices: number[] }[] = []
  let flat = 0
  let total = 0
  let coveredValue = 0
  for (const h of holdings) {
    if (!(h.amount > 0)) continue
    const v = h.valueUsd ?? 0
    total += v
    const p = h.coinId ? sparks[h.coinId]?.filter((x) => Number.isFinite(x) && x > 0) : undefined
    if (p && p.length >= 2) {
      lines.push({ amount: h.amount, prices: p })
      coveredValue += v
    } else flat += v
  }
  if (!lines.length) return null
  // align every line on its newest point and keep the length all of them share
  let n = Math.min(...lines.map((l) => l.prices.length))
  if (range === '24h') n = Math.min(n, POINTS_24H)
  if (n < 2) return null
  const values: number[] = []
  for (let i = 0; i < n; i++) {
    let sum = flat
    for (const l of lines) sum += l.amount * l.prices[l.prices.length - n + i]
    values.push(sum)
  }
  const first = values[0]
  const last = values[values.length - 1]
  return {
    values,
    changeUsd: last - first,
    changePct: first > 0 ? ((last - first) / first) * 100 : null,
    covered: total > 0 ? coveredValue / total : 0,
  }
}

/** Holdings for the coin row under the chart: biggest value first, at most `max`. */
export function topHoldings<T extends { valueUsd: number | null; amount: number }>(holdings: T[], max = 3): T[] {
  return [...holdings]
    .filter((h) => h.amount > 0 && (h.valueUsd ?? 0) > 0)
    .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))
    .slice(0, max)
}
