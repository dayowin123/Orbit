/** Turns a CoinGecko price series into SVG polyline points for a small sparkline. Pure, unit-tested. */

export interface SparklineResult {
  /** "x1,y1 x2,y2 …" for <Polyline points=…>. Empty when there is not enough data. */
  points: string
  /** Percent change first → last point, or null. */
  changePct: number | null
  min: number | null
  max: number | null
}

/** Keeps at most `max` evenly spaced values (always keeping the last one). */
export function downsample(values: number[], max = 60): number[] {
  if (values.length <= max) return values
  const out: number[] = []
  const step = (values.length - 1) / (max - 1)
  for (let i = 0; i < max; i++) out.push(values[Math.round(i * step)])
  return out
}

export function sparkline(values: number[], width: number, height: number, pad = 2): SparklineResult {
  const v = downsample(values.filter((x) => Number.isFinite(x)))
  if (v.length < 2) return { points: '', changePct: null, min: null, max: null }
  const min = Math.min(...v)
  const max = Math.max(...v)
  const span = max - min || 1
  const w = width - pad * 2
  const h = height - pad * 2
  const points = v
    .map((y, i) => {
      const px = pad + (i / (v.length - 1)) * w
      const py = pad + (max === min ? h / 2 : h - ((y - min) / span) * h)
      return `${px.toFixed(1)},${py.toFixed(1)}`
    })
    .join(' ')
  const changePct = v[0] > 0 ? ((v[v.length - 1] - v[0]) / v[0]) * 100 : null
  return { points, changePct, min, max }
}

/** CoinGecko market_chart `prices` ([ms, usd][]) → plain values. */
export function seriesValues(prices: [number, number][] | null | undefined): number[] {
  return (prices ?? []).map((p) => p[1])
}
