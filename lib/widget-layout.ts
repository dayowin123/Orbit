/**
 * Picks the home-screen widget layout for the size the launcher gives it (dp). Pure, unit-tested.
 *  - small:  price and 24h change (2x1, or anything narrow or short)
 *  - medium: adds the 7-day sparkline (2x2, 4x1, 3x2)
 *  - large:  adds the wallet balance and Circle tiles (4x2 and up), when the user has them on
 */
export type WidgetLayout = 'small' | 'medium' | 'large'

export const WIDGET_BREAKPOINTS = {
  /** Below this height (dp) only the price fits. */
  mediumMinHeight: 100,
  /** Below this width (dp) only the price fits. */
  mediumMinWidth: 140,
  /** From this size (dp) the balance and Circle tiles fit under the chart. */
  largeMinHeight: 170,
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

/** Chart width for a widget width: fills the row next to the price, within sensible bounds. */
export function chartWidthFor(width: number, layout: WidgetLayout): number {
  if (layout === 'small') return 0
  const w = Number.isFinite(width) && width > 0 ? width : 250
  // Large: the chart sits beside the price; medium: under it, full width.
  const target = layout === 'large' ? w - 28 - 110 : w - 28
  return Math.max(60, Math.min(Math.round(target), 320))
}
