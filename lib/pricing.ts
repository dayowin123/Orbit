/**
 * Dollar pricing helpers. Orbit is set in US dollars everywhere: Circle shares,
 * pot values, wallet value and prices all come from CoinGecko's `usd` field.
 */

/** Shape of /simple/price: { [coinId]: { usd: 1.23, usd_24h_change: -0.4, last_updated_at: 1765030000 } } */
export type SimplePrice = Record<string, Partial<Record<string, number>>>

/** USD price for a CoinGecko id, or null when CoinGecko returned none. */
export function usdPrice(prices: SimplePrice, coinId: string): number | null {
  const v = prices[coinId]?.usd
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
}

export function usd24hChange(prices: SimplePrice, coinId: string): number | null {
  const v = prices[coinId]?.usd_24h_change
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** CoinGecko last_updated_at (unix seconds) → ms, or null. */
export function lastUpdatedMs(prices: SimplePrice, coinId: string): number | null {
  const v = prices[coinId]?.last_updated_at
  return typeof v === 'number' && v > 0 ? v * 1000 : null
}

export interface Holding {
  coinId: string | null
  amount: number
}

/** Total value in USD of holdings that have a price. */
export function portfolioUsd(prices: SimplePrice, holdings: Holding[]): number {
  let total = 0
  for (const h of holdings) {
    if (!h.coinId) continue
    const p = usdPrice(prices, h.coinId)
    if (p !== null) total += p * h.amount
  }
  return total
}

export function formatUsd(value: number): string {
  const abs = Math.abs(value)
  const digits = abs >= 1000 ? 0 : abs >= 1 || abs === 0 ? 2 : abs >= 0.01 ? 4 : 6
  const num = abs.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  return `${value < 0 ? '-' : ''}$${num}`
}

/** Plain words for text-to-speech, e.g. "1,250 dollars". */
export function spokenUsd(value: number): string {
  const rounded = Math.abs(value) >= 100 ? Math.round(value) : Math.round(value * 100) / 100
  return `${rounded.toLocaleString('en-US')} dollars`
}

/** Compact token amount for lists: up to 6 significant decimals, no trailing zeros. */
export function formatTokenAmount(amount: number, symbol?: string): string {
  const abs = Math.abs(amount)
  const max = abs >= 1000 ? 2 : abs >= 1 ? 4 : 8
  const s = amount.toLocaleString('en-US', { maximumFractionDigits: max })
  return symbol ? `${s} ${symbol}` : s
}
