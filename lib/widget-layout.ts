/**
 * Picks the home-screen widget layout for the size the launcher gives it (dp), and which coins each
 * layout shows. Pure, unit-tested. There is no coin setting: the widget shows several coins itself.
 *  - small:  one coin at a time, rotating SKR, SOL, BTC, ETH on each widget update (2x1, or narrow/short)
 *  - medium: SKR, SOL, BTC with price and 24h change; a 7-day mini chart on the SKR row when wide enough
 *  - large:  SKR, SOL, BTC, ETH, JUP, plus the wallet balance and Circle tiles the user has on (4x3 and up)
 */
export type WidgetLayout = 'small' | 'medium' | 'large'

export const WIDGET_BREAKPOINTS = {
  /** Below this height (dp) only one coin fits. */
  mediumMinHeight: 100,
  /** Below this width (dp) only one coin fits. */
  mediumMinWidth: 140,
  /** From this size (dp) five coin lines and the balance and Circle tiles fit (4x3). */
  largeMinHeight: 190,
  largeMinWidth: 220,
} as const

export function widgetLayout(width: number, height: number): WidgetLayout {
  const w = Number.isFinite(width) && width > 0 ? width : 0
  const h = Number.isFinite(height) && height > 0 ? height : 0
  // Unknown size (0): the medium layout reads well at any size.
  if (!w || !h) return 'medium'
  const b = WIDGET_BREAKPOINTS
  if (w < b.mediumMinWidth || h < b.mediumMinHeight) return 'small'
  if (w >= b.largeMinWidth && h >= b.largeMinHeight) return 'large'
  return 'medium'
}

/** A coin the widget shows. Ids are CoinGecko ids. */
export interface WidgetCoin {
  id: string
  symbol: string
}

/** Every coin the widget shows, in display order. */
export const WIDGET_COINS: readonly WidgetCoin[] = [
  { id: 'seeker', symbol: 'SKR' },
  { id: 'solana', symbol: 'SOL' },
  { id: 'bitcoin', symbol: 'BTC' },
  { id: 'ethereum', symbol: 'ETH' },
  { id: 'jupiter-exchange-solana', symbol: 'JUP' },
] as const

/** Coins the small widget rotates through, one per update. */
export const SMALL_ROTATION: readonly string[] = ['seeker', 'solana', 'bitcoin', 'ethereum']

const LIST_SIZE: Record<Exclude<WidgetLayout, 'small'>, number> = { medium: 3, large: 5 }

/** The coin ids a layout lists (small: the one coin at `rotation`). */
export function coinsForLayout(layout: WidgetLayout, rotation = 0): string[] {
  if (layout === 'small') return [SMALL_ROTATION[rotationIndex(rotation)]]
  return WIDGET_COINS.slice(0, LIST_SIZE[layout]).map((c) => c.id)
}

/** A stored rotation value made safe (old snapshots have none; anything odd starts at SKR). */
export function rotationIndex(value: unknown): number {
  const n = typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
  return n % SMALL_ROTATION.length
}

/** The small widget's next coin: one step on from the previous update, wrapping after ETH. */
export function nextRotation(previous: unknown): number {
  const had = typeof previous === 'number' && Number.isInteger(previous) && previous >= 0
  return had ? rotationIndex((previous as number) + 1) : 0
}

/** Symbol for a coin id ('?' for an unknown id, so the widget never draws a blank). */
export const widgetSymbol = (id: string) => WIDGET_COINS.find((c) => c.id === id)?.symbol ?? '?'

/**
 * Width (dp) of the 7-day mini chart on the medium layout's SKR row, or 0 when it does not fit
 * beside the symbol, price and change (narrow 2x2). Small and large layouts have no chart.
 */
export function chartWidthFor(width: number, layout: WidgetLayout): number {
  if (layout !== 'medium') return 0
  const w = Number.isFinite(width) && width > 0 ? width : 0
  // 28 dp padding + about 150 dp for "SKR  $0.0000  ▲ 0.00%"; the chart needs at least 36 dp.
  const room = Math.round(w - 28 - 150)
  return room >= 36 ? Math.min(room, 90) : 0
}

/** One coin row as the widget snapshot stores it. */
export interface WidgetCoinRow {
  id: string
  symbol: string
  /** Formatted USD price, e.g. "$0.0123", or null when CoinGecko had none yet. */
  price: string | null
  /** 24h change in percent. */
  change: number | null
}

/** The fields of a CoinGecko /coins/markets row the widget reads. */
export interface MarketLike {
  id: string
  current_price: number | null
  price_change_percentage_24h: number | null
  sparkline_in_7d?: { price: number[] }
}

/**
 * Coin rows for every widget coin from one /coins/markets answer. A coin missing from the answer
 * keeps its previous row, so a partial or failed fetch never blanks the widget.
 */
export function coinRowsFrom(
  rows: MarketLike[],
  previous: WidgetCoinRow[] | null | undefined,
  format: (usd: number) => string,
): WidgetCoinRow[] {
  return WIDGET_COINS.map((c) => {
    const r = rows.find((x) => x?.id === c.id)
    const old = previous?.find((x) => x?.id === c.id)
    const p = r?.current_price
    const ch = r?.price_change_percentage_24h
    return {
      id: c.id,
      symbol: c.symbol,
      price: typeof p === 'number' && Number.isFinite(p) && p >= 0 ? format(p) : (old?.price ?? null),
      change: typeof ch === 'number' && Number.isFinite(ch) ? ch : (old?.change ?? null),
    }
  })
}

/** The same /coins/markets answer as a /simple/price map (usd, usd_24h_change) for Circle math. */
export function simplePriceFrom(rows: MarketLike[]): Record<string, { usd?: number; usd_24h_change?: number }> {
  const out: Record<string, { usd?: number; usd_24h_change?: number }> = {}
  for (const r of rows) {
    if (!r || typeof r.id !== 'string') continue
    const e: { usd?: number; usd_24h_change?: number } = {}
    if (typeof r.current_price === 'number' && Number.isFinite(r.current_price)) e.usd = r.current_price
    if (typeof r.price_change_percentage_24h === 'number' && Number.isFinite(r.price_change_percentage_24h))
      e.usd_24h_change = r.price_change_percentage_24h
    out[r.id] = e
  }
  return out
}
