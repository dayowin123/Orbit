/** Profile Holdings: how the wallet's dollar value splits across coins (share bar + legend). */

export const ALLOCATION_COLORS = ['#C9CCD6', '#2EBD6B', '#E0A33B', '#E86FA8', '#5FD4E8'] as const
const FIXED: Record<string, string> = { SOL: '#7B61FF', USDC: '#4F7CFF' }

export interface AllocationSlice {
  symbol: string
  /** 0..1 of the priced total. */
  share: number
  color: string
}

/**
 * Shares of the total dollar value, largest first. SOL is violet and USDC blue; other coins take
 * the next free colour. Coins without a price are left out. Shares sum to 1 (or the list is empty).
 */
export function allocation(holdings: { symbol: string; valueUsd: number | null }[]): AllocationSlice[] {
  const priced = holdings.filter((h) => h.valueUsd !== null && h.valueUsd > 0) as { symbol: string; valueUsd: number }[]
  const total = priced.reduce((s, h) => s + h.valueUsd, 0)
  if (!(total > 0)) return []
  let next = 0
  return priced
    .sort((a, b) => b.valueUsd - a.valueUsd)
    .map((h) => ({
      symbol: h.symbol,
      share: h.valueUsd / total,
      color: FIXED[h.symbol] ?? ALLOCATION_COLORS[next++ % ALLOCATION_COLORS.length],
    }))
}

/** Legend label for a share: "98%", "1.8%", "<0.1%", "0%". */
export function sharePct(share: number): string {
  if (!(share > 0)) return '0%'
  const pct = share * 100
  if (pct < 0.1) return '<0.1%'
  if (pct < 10) return `${Number(pct.toFixed(1))}%`
  return `${Math.round(pct)}%`
}

/** Stablecoins draw a flat grey line on Profile (their tiny wiggles are noise). */
export const STABLE_COIN_IDS = new Set(['usd-coin', 'tether'])
