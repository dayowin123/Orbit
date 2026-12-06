/**
 * Price chart geometry from CoinGecko series ([ms, price][]). Pure, unit-tested.
 * Used by the coin-page chart (touch scrub) and the markets strip.
 */

export type Point = [number, number]

export const RANGES = [
  { value: '1D', label: '1D', days: 1, refreshMs: 60_000 },
  { value: '7D', label: '7D', days: 7, refreshMs: 300_000 },
  { value: '1M', label: '1M', days: 30, refreshMs: 0 },
  { value: '1Y', label: '1Y', days: 365, refreshMs: 0 },
] as const
export type RangeId = (typeof RANGES)[number]['value']
export const rangeOf = (id: RangeId) => RANGES.find((r) => r.value === id)!

/** Keeps at most `max` evenly spaced points, always keeping the first and last. */
export function thin(points: Point[], max = 240): Point[] {
  const p = points.filter((x) => Number.isFinite(x[0]) && Number.isFinite(x[1]))
  if (p.length <= max) return p
  const out: Point[] = []
  const step = (p.length - 1) / (max - 1)
  for (let i = 0; i < max; i++) out.push(p[Math.round(i * step)])
  return out
}

/**
 * Appends the latest live price (from /simple/price) when it is newer than the series' last point,
 * so a 1D chart moves between market_chart refreshes.
 */
export function withLivePoint(points: Point[], live: { price: number | null; at: number | null } | null): Point[] {
  if (!live || live.price == null || live.at == null || !points.length) return points
  const last = points[points.length - 1]
  if (live.at <= last[0]) return points
  return [...points, [live.at, live.price]]
}

export interface ChartGeometry {
  line: string
  area: string
  min: number
  max: number
  first: number
  last: number
  changePct: number | null
  /** x position (px) of each point, for scrubbing. */
  xs: number[]
  ys: number[]
  points: Point[]
}

export function chartGeometry(series: Point[], width: number, height: number, padY = 6): ChartGeometry | null {
  const pts = thin(series)
  if (pts.length < 2 || width <= 0 || height <= 0) return null
  const vals = pts.map((p) => p[1])
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  const span = max - min || Math.abs(max) * 0.01 || 1
  const t0 = pts[0][0]
  const t1 = pts[pts.length - 1][0]
  const tspan = t1 - t0 || 1
  const h = height - padY * 2
  const xs = pts.map((p) => ((p[0] - t0) / tspan) * width)
  const ys = pts.map((p) => padY + (max === min ? h / 2 : h - ((p[1] - min) / span) * h))
  const line = xs.map((x, i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${ys[i].toFixed(1)}`).join(' ')
  const area = `${line} L${width.toFixed(1)} ${height} L0 ${height} Z`
  const first = vals[0]
  const last = vals[vals.length - 1]
  return {
    line,
    area,
    min,
    max,
    first,
    last,
    changePct: first > 0 ? ((last - first) / first) * 100 : null,
    xs,
    ys,
    points: pts,
  }
}

/** Index of the point nearest to x (binary search over sorted xs). */
export function nearestIndex(xs: number[], x: number): number {
  if (!xs.length) return -1
  let lo = 0
  let hi = xs.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (xs[mid] < x) lo = mid
    else hi = mid
  }
  return Math.abs(xs[lo] - x) <= Math.abs(xs[hi] - x) ? lo : hi
}

/** Scrub label time: clock time for 1D, date + time for 7D, date otherwise. Uses the phone's locale/time zone. */
export function formatChartTime(ms: number, range: RangeId): string {
  const d = new Date(ms)
  if (range === '1D') return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (range === '7D')
    return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: range === '1Y' ? 'numeric' : undefined,
  })
}
