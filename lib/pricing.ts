/**
 * Dollar pricing helpers. Teza8 is set in US dollars everywhere: Circle shares,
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
  // Micro-priced coins (BONK ~ $0.0000019) keep 4 significant digits instead of rounding to $0.000002.
  if (abs > 0 && abs < 0.0001)
    return `${value < 0 ? '-' : ''}$${abs.toLocaleString('en-US', { maximumSignificantDigits: 4, maximumFractionDigits: 12 })}`
  const digits = abs >= 1000 ? 0 : abs >= 1 || abs === 0 ? 2 : abs >= 0.01 ? 4 : 6
  const num = abs.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  return `${value < 0 ? '-' : ''}$${num}`
}

/**
 * Dollar amounts that are whole cents (Circle shares, pots, dues): always two decimals, so $0.10
 * never reads $0.1000 or $0.1. "$1,250.00".
 */
export function formatUsdCents(value: number): string {
  const n = Math.round(Math.abs(value) * 100) / 100
  const s = n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return `${value < 0 && n > 0 ? '-' : ''}$${s}`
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

/**
 * Wallet 24h change from CoinGecko 24h % changes: each holding's value 24 hours ago is
 * value / (1 + change/100). Holdings without a price or change count as unchanged.
 */
export function portfolioChange24h(holdings: { valueUsd: number | null; change24hPct: number | null }[]): {
  changeUsd: number
  changePct: number | null
} {
  let now = 0
  let before = 0
  for (const h of holdings) {
    if (h.valueUsd === null || !Number.isFinite(h.valueUsd)) continue
    now += h.valueUsd
    const c = h.change24hPct
    before += c !== null && Number.isFinite(c) && c > -100 ? h.valueUsd / (1 + c / 100) : h.valueUsd
  }
  const changeUsd = now - before
  return { changeUsd, changePct: before > 0 ? (changeUsd / before) * 100 : null }
}

/** "+$12.30 (+1.20%) 24h" style label for a USD change (signs, no arrow glyphs). */
export function changeLabel(changeUsd: number, changePct: number | null): string {
  const sign = changeUsd >= 0 ? '+' : '−'
  const pct = changePct !== null ? ` (${sign}${Math.abs(changePct).toFixed(2)}%)` : ''
  return `${sign}${formatUsd(Math.abs(changeUsd))}${pct} 24h`
}
