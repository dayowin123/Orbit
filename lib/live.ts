/**
 * Live prices (pure, unit-tested). Second-by-second prices for the live charts come from free,
 * keyless exchange tickers, never from CoinGecko, so the live charts add no CoinGecko calls:
 *
 *   Coinbase Exchange  GET https://api.exchange.coinbase.com/products/<BTC-USD>/ticker
 *   Kraken (fallback)  GET https://api.kraken.com/0/public/Ticker?pair=<XBTUSD>
 *
 * (Pyth Hermes was the first choice, but since Pyth's Aug 2026 upgrade every Hermes price call
 * needs a paid API key.) The functions marked 'worklet' also run on the UI thread (Reanimated).
 */

export interface LiveFeed {
  /** Coinbase Exchange product id. */
  coinbase: string
  /** Kraken pair, when Kraken lists the coin. */
  kraken?: string
}

/** CoinGecko id -> exchange tickers. Coins not listed here keep their CoinGecko prices. */
export const LIVE_FEEDS: Record<string, LiveFeed> = {
  bitcoin: { coinbase: 'BTC-USD', kraken: 'XBTUSD' },
  solana: { coinbase: 'SOL-USD', kraken: 'SOLUSD' },
  ethereum: { coinbase: 'ETH-USD', kraken: 'ETHUSD' },
  seeker: { coinbase: 'SKR-USD' },
}

export const hasLiveFeed = (coinId: string | null | undefined): coinId is string => !!coinId && coinId in LIVE_FEEDS

/** Poll every 2.5 s while a live chart is on screen; back off after repeated failures. */
export const LIVE_POLL_MS = 2_500
export const LIVE_BACKOFF_MS = 10_000
export const LIVE_FAILS_BEFORE_BACKOFF = 3
/** Rolling in-memory buffer: 120 ticks is about 5 minutes at 2.5 s. */
export const LIVE_BUFFER = 120
/** How long the line takes to glide to a new tick. */
export const LIVE_GLIDE_MS = 900

export const coinbaseTickerUrl = (product: string) =>
  `https://api.exchange.coinbase.com/products/${encodeURIComponent(product)}/ticker`
export const krakenTickerUrl = (pair: string) =>
  `https://api.kraken.com/0/public/Ticker?pair=${encodeURIComponent(pair)}`
/** One-minute candles (to read a round's start price). */
export const coinbaseCandlesUrl = (product: string, startS: number, endS: number) =>
  `https://api.exchange.coinbase.com/products/${encodeURIComponent(product)}/candles?granularity=60` +
  `&start=${new Date(startS * 1000).toISOString()}&end=${new Date(endS * 1000).toISOString()}`

const positive = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}

/** {"price":"47314.87",...} -> 47314.87 */
export function parseCoinbaseTicker(body: unknown): number | null {
  return body && typeof body === 'object' ? positive((body as { price?: unknown }).price) : null
}

/** {"result":{"XXBTZUSD":{"c":["47314.8","0.1"]}}} -> 47314.8 (last trade). */
export function parseKrakenTicker(body: unknown): number | null {
  const result = (body as { result?: Record<string, { c?: unknown[] }> } | null)?.result
  if (!result || typeof result !== 'object') return null
  const first = Object.values(result)[0]
  return Array.isArray(first?.c) ? positive(first.c[0]) : null
}

/**
 * Coinbase candles are [[time, low, high, open, close, volume], ...], newest first. Returns the
 * open of the minute that contains `atS` (or the nearest earlier/later candle).
 */
export function priceAtFromCandles(body: unknown, atS: number): number | null {
  if (!Array.isArray(body)) return null
  const rows = body
    .filter((r): r is number[] => Array.isArray(r) && r.length >= 5 && r.every((x) => typeof x === 'number'))
    .sort((a, b) => a[0] - b[0])
  if (!rows.length) return null
  const minute = Math.floor(atS / 60) * 60
  const exact = rows.find((r) => r[0] === minute)
  const best =
    exact ?? rows.reduce((acc, r) => (Math.abs(r[0] - minute) < Math.abs(acc[0] - minute) ? r : acc), rows[0])
  return positive(best[3])
}

export interface Tick {
  /** ms since epoch */
  t: number
  v: number
}

/** Appends a tick, drops repeats older than the last one, keeps at most `max`. */
export function pushTick(buf: Tick[], tick: Tick, max = LIVE_BUFFER): Tick[] {
  if (!(tick.v > 0) || !Number.isFinite(tick.v)) return buf
  const last = buf[buf.length - 1]
  if (last && tick.t <= last.t) return buf
  const next = [...buf, tick]
  return next.length > max ? next.slice(next.length - max) : next
}

/** Value range for the chart, always including the target, padded so the line never touches the edge. */
export function liveRange(values: number[], target?: number | null): { min: number; max: number } {
  const v = values.filter((x) => Number.isFinite(x) && x > 0)
  if (target != null && target > 0) v.push(target)
  if (!v.length) return { min: 0, max: 1 }
  let min = Math.min(...v)
  let max = Math.max(...v)
  const span = max - min || Math.max(max * 0.001, 1e-9)
  min -= span * 0.15
  max += span * 0.15
  return { min, max }
}

/** Ease-out cubic, 0..1. */
export function easeOut(p: number): number {
  'worklet'
  const c = Math.min(1, Math.max(0, p))
  return 1 - (1 - c) * (1 - c) * (1 - c)
}

/**
 * Smooth SVG path through points (quadratic curves through the midpoints). Returns '' for fewer
 * than two points.
 */
export function smoothPath(xs: number[], ys: number[]): string {
  'worklet'
  const n = Math.min(xs.length, ys.length)
  if (n < 2) return ''
  let d = `M${xs[0].toFixed(1)} ${ys[0].toFixed(1)}`
  if (n === 2) return d + ` L${xs[1].toFixed(1)} ${ys[1].toFixed(1)}`
  for (let i = 1; i < n - 1; i++) {
    const mx = (xs[i] + xs[i + 1]) / 2
    const my = (ys[i] + ys[i + 1]) / 2
    d += ` Q${xs[i].toFixed(1)} ${ys[i].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`
  }
  d += ` L${xs[n - 1].toFixed(1)} ${ys[n - 1].toFixed(1)}`
  return d
}

/** Price -> y pixel. */
export function yFor(v: number, min: number, max: number, height: number, pad: number): number {
  'worklet'
  const span = max - min || 1
  return pad + (1 - (v - min) / span) * (height - pad * 2)
}

/**
 * Geometry of the time-scrolling live line: past ticks inside the window plus a moving head at
 * `now` whose value glides from `from` to `to`. x runs from (now - windowMs) at 0 to now at `width`.
 */
export function liveLine(
  ts: number[],
  vs: number[],
  now: number,
  windowMs: number,
  head: number,
  min: number,
  max: number,
  width: number,
  height: number,
  pad: number,
): { d: string; x: number; y: number; x0: number } {
  'worklet'
  const xs: number[] = []
  const ys: number[] = []
  const start = now - windowMs
  const right = width - pad
  let hasPrev = false
  let prevT = 0
  let prevV = 0
  for (let i = 0; i < ts.length; i++) {
    if (ts[i] < start) {
      hasPrev = true
      prevT = ts[i]
      prevV = vs[i]
      continue
    }
    if (!xs.length && hasPrev) {
      // clip the segment that crosses the left edge
      const f = (start - prevT) / (ts[i] - prevT)
      xs.push(pad)
      ys.push(yFor(prevV + (vs[i] - prevV) * f, min, max, height, pad))
    }
    xs.push(pad + ((ts[i] - start) / windowMs) * (right - pad))
    ys.push(yFor(vs[i], min, max, height, pad))
  }
  if (!xs.length && hasPrev) {
    // every tick has scrolled off: carry the last one in from the left edge
    xs.push(pad)
    ys.push(yFor(prevV, min, max, height, pad))
  }
  const hy = yFor(head, min, max, height, pad)
  xs.push(right)
  ys.push(hy)
  return { d: smoothPath(xs, ys), x: right, y: hy, x0: xs[0] }
}

/** Index-scaled sparkline whose last point is `head` (the live price gliding in). */
export function tailLine(
  values: number[],
  head: number,
  min: number,
  max: number,
  width: number,
  height: number,
  pad: number,
): { d: string; x: number; y: number; x0: number } {
  'worklet'
  const n = values.length + 1
  const xs: number[] = []
  const ys: number[] = []
  for (let i = 0; i < n; i++) {
    xs.push(pad + (i / (n - 1)) * (width - pad * 2))
    ys.push(yFor(i < values.length ? values[i] : head, min, max, height, pad))
  }
  return { d: smoothPath(xs, ys), x: xs[n - 1], y: ys[n - 1], x0: xs[0] }
}

/** Closes a line path down to `bottom` so it can carry the gradient fill under the line. */
export function areaPath(d: string, x0: number, x1: number, bottom: number): string {
  'worklet'
  if (!d) return ''
  return `${d} L${x1.toFixed(1)} ${bottom.toFixed(1)} L${x0.toFixed(1)} ${bottom.toFixed(1)} Z`
}

/**
 * Direction of a live chart: true (bullish, green) when the price is at or above the round's
 * target; without a target, when the 24h change (or else the line's own trend) is not negative.
 */
export function isBullish(price: number | null, target: number | null, changePct?: number | null, first?: number) {
  if (price == null) return true
  if (target != null && target > 0) return price >= target
  if (changePct != null && Number.isFinite(changePct)) return changePct >= 0
  return first == null || price >= first
}

/** mm:ss (h:mm:ss from an hour) until `endS`. */
export function countdown(endS: number, nowMs: number): string {
  const s = Math.max(0, Math.floor(endS - nowMs / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const two = (x: number) => String(x).padStart(2, '0')
  return h ? `${h}:${two(m)}:${two(sec)}` : `${two(m)}:${two(sec)}`
}

/**
 * Up / Down split of a round's stakes against its start price: a guess above the start is "Up",
 * below is "Down". Null when there is nothing to split.
 */
export function upDownSplit(
  entries: { guess: number; stakeUsdc: number }[],
  start: number | null | undefined,
): { up: number; down: number } | null {
  if (!(start && start > 0)) return null
  let up = 0
  let down = 0
  for (const e of entries) {
    if (!(e.stakeUsdc > 0)) continue
    if (e.guess > start) up += e.stakeUsdc
    else if (e.guess < start) down += e.stakeUsdc
  }
  const total = up + down
  if (!(total > 0)) return null
  const upPct = Math.round((up / total) * 100)
  return { up: upPct, down: 100 - upPct }
}

/** Splits a formatted price into characters for the rolling-digit display. */
export function priceChars(text: string): { ch: string; digit: number | null }[] {
  return [...text].map((ch) => ({ ch, digit: /[0-9]/.test(ch) ? Number(ch) : null }))
}

/** Numeric value of a formatted price ("$1,234.56" -> 1234.56), or null (for tick flashes). */
export function priceValue(text: string): number | null {
  const cleaned = text.replace(/[^0-9.-]/g, '')
  if (!/\d/.test(cleaned)) return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

/** A member's guess drawn as a marker line on the live chart. */
export interface GuessMarker {
  value: number
  label: string
}

/** Markers within this fraction of the live price widen the chart's range; others are pinned to an edge. */
export const MARKER_RANGE_PCT = 0.04

/** Guesses close enough to the price to fit on the chart (far ones are pinned to the edge with an arrow). */
export function markersInRange(markers: GuessMarker[], price: number | null): number[] {
  if (!(price && price > 0)) return []
  return markers.map((m) => m.value).filter((v) => v > 0 && Math.abs(v - price) / price <= MARKER_RANGE_PCT)
}

/** Fraction of time left (1 at `fromS`, 0 at `toS`) for the countdown ring. */
export function ringProgress(fromS: number, toS: number, nowMs: number): number {
  const span = toS - fromS
  if (!(span > 0)) return 0
  return Math.max(0, Math.min(1, (toS - nowMs / 1000) / span))
}

/** "↑ Sam $151.20" when a marker sits above the chart, "↓" below, plain when on it. */
export function markerText(m: GuessMarker, min: number, max: number): string {
  const p = `${m.label} $${m.value >= 1000 ? m.value.toFixed(0) : m.value.toFixed(2)}`
  if (m.value > max) return `↑ ${p}`
  if (m.value < min) return `↓ ${p}`
  return p
}
