import { useEffect, useId, useMemo } from 'react'
import Animated, {
  Easing,
  SharedValue,
  useAnimatedProps,
  useAnimatedReaction,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Defs, LinearGradient, Line, Path, RadialGradient, Stop, Text as SvgText } from 'react-native-svg'
import { colors, fonts } from '@/constants/theme'
import {
  areaPath,
  GuessMarker,
  isBullish,
  LIVE_GLIDE_MS,
  liveLine,
  liveRange,
  markersInRange,
  markerText,
  tailLine,
  Tick,
  yFor,
} from '@/lib/live'
import { downsample } from '@/lib/sparkline'

const APath = Animated.createAnimatedComponent(Path)
const ACircle = Animated.createAnimatedComponent(Circle)
const ALine = Animated.createAnimatedComponent(Line)
const AText = Animated.createAnimatedComponent(SvgText)

type Geom = { d: string; x: number; y: number; x0: number }

/** Smooth glide toward a new tick: fast start, long soft landing (no visible jump). */
const GLIDE_EASING = Easing.bezier(0.22, 1, 0.36, 1)

/** A shared value that glides to `target` on the UI thread. */
function useGlide(target: number, reduced: boolean, duration = LIVE_GLIDE_MS) {
  const v = useSharedValue(target)
  useEffect(() => {
    v.value = reduced ? target : withTiming(target, { duration, easing: GLIDE_EASING })
  }, [target, reduced, duration, v])
  return v
}

/** 0..1 phase that loops forever while mounted (drives the halo rings around the leading dot). */
function usePulse(reduced: boolean, period = 1800) {
  const p = useSharedValue(0)
  useEffect(() => {
    if (reduced) {
      p.value = 0
      return
    }
    p.value = 0
    p.value = withRepeat(withTiming(1, { duration: period, easing: Easing.linear }), -1, false)
  }, [reduced, period, p])
  return p
}

/** 1 = bullish (green), 0 = bearish (red); cross-fades in 260 ms when the direction flips. */
function useDirection(up: boolean, reduced: boolean, follow = true) {
  const dir = useSharedValue(up ? 1 : 0)
  useEffect(() => {
    if (!follow) return
    dir.value = reduced ? (up ? 1 : 0) : withTiming(up ? 1 : 0, { duration: 260 })
  }, [up, reduced, follow, dir])
  return dir
}

function Defs2({ id, color, fill }: { id: string; color: string; fill: number }) {
  return (
    <>
      <RadialGradient id={`${id}glow`} cx="50%" cy="50%" r="50%">
        <Stop offset="0" stopColor={color} stopOpacity={0.6} />
        <Stop offset="1" stopColor={color} stopOpacity={0} />
      </RadialGradient>
      <LinearGradient id={`${id}fill`} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={color} stopOpacity={fill} />
        <Stop offset="1" stopColor={color} stopOpacity={0} />
      </LinearGradient>
    </>
  )
}

/**
 * One colour layer of a live chart: gradient fill, line, two staggered halo rings, soft glow and
 * the leading dot. The chart draws a green and a red layer and cross-fades them by direction, so
 * the colour always follows the price and never relies on re-rendering SVG gradients.
 */
function Layer({
  geom,
  color,
  id,
  show,
  pulse,
  bottom,
  strokeWidth,
  dot,
}: {
  geom: SharedValue<Geom>
  color: string
  id: string
  /** 0..1 visibility of this layer. */
  show: SharedValue<number>
  pulse: SharedValue<number>
  bottom: number
  strokeWidth: number
  dot: number
}) {
  const area = useAnimatedProps(() => ({
    d: areaPath(geom.value.d, geom.value.x0, geom.value.x, bottom),
    opacity: show.value,
  }))
  const line = useAnimatedProps(() => ({ d: geom.value.d, opacity: show.value }))
  // soft glow under the line (a wide, faint copy of the stroke; SVG blur is not used on Android)
  const glowLine = useAnimatedProps(() => ({ d: geom.value.d, opacity: 0.22 * show.value }))
  const halo = (offset: number) => {
    'worklet'
    const p = (pulse.value + offset) % 1
    // ease-out growth, fade with the square of the remaining life
    const e = 1 - (1 - p) * (1 - p) * (1 - p)
    return {
      cx: geom.value.x,
      cy: geom.value.y,
      r: dot + e * dot * 3.2,
      strokeOpacity: 0.7 * (1 - p) * (1 - p) * show.value,
      fillOpacity: 0.16 * (1 - p) * show.value,
    }
  }
  const halo1 = useAnimatedProps(() => halo(0))
  const halo2 = useAnimatedProps(() => halo(0.5))
  const glow = useAnimatedProps(() => ({
    cx: geom.value.x,
    cy: geom.value.y,
    r: dot * 2.6 + Math.sin(pulse.value * Math.PI * 2) * dot * 0.35,
    opacity: show.value,
  }))
  const core = useAnimatedProps(() => ({ cx: geom.value.x, cy: geom.value.y, opacity: show.value }))
  return (
    <>
      <APath animatedProps={area} fill={`url(#${id}fill)`} stroke="none" />
      <APath
        animatedProps={glowLine}
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth * 3.2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <APath
        animatedProps={line}
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <ACircle animatedProps={halo1} fill={color} stroke={color} strokeWidth={1.2} />
      <ACircle animatedProps={halo2} fill={color} stroke={color} strokeWidth={1.2} />
      <ACircle animatedProps={glow} fill={`url(#${id}glow)`} />
      <ACircle animatedProps={core} r={dot} fill={color} stroke={colors.bg} strokeWidth={1.2} />
    </>
  )
}

function DirectionalLayers(props: {
  geom: SharedValue<Geom>
  dir: SharedValue<number>
  pulse: SharedValue<number>
  id: string
  bottom: number
  strokeWidth: number
  dot: number
}) {
  const { dir, id, ...rest } = props
  const green = useDerivedValue(() => dir.value)
  const red = useDerivedValue(() => 1 - dir.value)
  return (
    <>
      <Layer {...rest} id={`${id}r`} color={colors.red} show={red} />
      <Layer {...rest} id={`${id}g`} color={colors.green} show={green} />
    </>
  )
}

function useGradientId() {
  return `lc${useId().replace(/[^a-zA-Z0-9]/g, '')}`
}

/**
 * Home market card line: the CoinGecko 7-day series with its last point following the live price.
 * When a new price arrives the tail glides to it, the halo around the leading dot keeps pulsing and
 * a soft gradient sits under the line. Green when the coin is up over 24h (or, without a 24h
 * change, when the line is up), red when down. All animation runs on the UI thread (Reanimated).
 */
export function LiveSparkline({
  values,
  live,
  changePct,
  width = 112,
  height = 34,
  strokeWidth = 1.6,
  dot = 2.8,
  fill = 0.22,
  points = 48,
}: {
  values: number[]
  live: number | null
  /** 24h change in %, so the colour matches the change label beside it. */
  changePct?: number | null
  width?: number
  height?: number
  strokeWidth?: number
  dot?: number
  /** top opacity of the gradient fill under the line */
  fill?: number
  /** at most this many points are drawn */
  points?: number
}) {
  const reduced = useReducedMotion()
  const id = useGradientId()
  const base = useMemo(
    () =>
      downsample(
        values.filter((x) => Number.isFinite(x) && x > 0),
        points,
      ),
    [values, points],
  )
  const head = live ?? base[base.length - 1] ?? 0
  const range = useMemo(() => liveRange([...base, head]), [base, head])
  const up = isBullish(head, null, changePct, base[0])
  const dir = useDirection(up, reduced)
  const headV = useGlide(head, reduced)
  const minV = useGlide(range.min, reduced, 700)
  const maxV = useGlide(range.max, reduced, 700)
  const pulse = usePulse(reduced)
  const pts = useSharedValue<number[]>(base)
  useEffect(() => {
    pts.value = base
  }, [base, pts])
  const pad = Math.max(4, dot * 1.6)
  const geom = useDerivedValue(() => tailLine(pts.value, headV.value, minV.value, maxV.value, width, height, pad))
  if (base.length < 2 || !(width > 0)) return null
  return (
    <Svg width={width} height={height} accessibilityLabel={`Live line, ${up ? 'up' : 'down'}`}>
      <Defs>
        <Defs2 id={`${id}g`} color={colors.green} fill={fill} />
        <Defs2 id={`${id}r`} color={colors.red} fill={fill} />
      </Defs>
      <DirectionalLayers
        geom={geom}
        dir={dir}
        pulse={pulse}
        id={id}
        bottom={height}
        strokeWidth={strokeWidth}
        dot={dot}
      />
    </Svg>
  )
}

/**
 * Up-or-Down round chart: the live price as a line that scrolls forward in time, with a pulsing
 * glow ring on the leading dot, a gradient fill under the line and a dashed target line at the
 * round's start price. Green (line, fill, dot) at or above the target, red below; the colour
 * cross-fades the moment the gliding line crosses the target. Time advances on the UI thread
 * every frame while `active`; prices arrive every ~2.5 s and the head glides between them.
 */
export function LiveRoundChart({
  ticks,
  fallback,
  target,
  targetLabel,
  width,
  height = 150,
  windowMs = 90_000,
  active,
  markers = [],
}: {
  /** Members' guesses as labelled lines (Aviator-like feel, no multipliers). */
  markers?: GuessMarker[]
  ticks: Tick[]
  /** Price to show while no live tick has arrived (or the feed is down). */
  fallback: number | null
  target: number | null
  targetLabel?: string
  width: number
  height?: number
  windowMs?: number
  active: boolean
}) {
  const reduced = useReducedMotion()
  const id = useGradientId()
  const latest = ticks.length ? ticks[ticks.length - 1].v : fallback
  const head = latest ?? target ?? 0
  const past = useMemo(() => ticks.slice(0, -1), [ticks])
  const inRange = useMemo(() => markersInRange(markers, head), [markers, head])
  const range = useMemo(
    () => liveRange([...past.map((p) => p.v), head, ...inRange], target),
    [past, head, target, inRange],
  )
  const up = isBullish(head, target, null, past[0]?.v)

  const headV = useGlide(head, reduced)
  const minV = useGlide(range.min, reduced, 700)
  const maxV = useGlide(range.max, reduced, 700)
  const pulse = usePulse(reduced || !active)
  // With a target the colour is driven by the reaction below; without one it follows the trend.
  const dir = useDirection(up, reduced, target == null)
  // Flip colour exactly when the gliding head crosses the target (not when the tick lands).
  useAnimatedReaction(
    () => (target == null ? null : headV.value >= target),
    (now, prev) => {
      if (now == null || now === prev) return
      dir.set(reduced ? (now ? 1 : 0) : withTiming(now ? 1 : 0, { duration: 260 }))
    },
    [target, reduced],
  )
  const ts = useSharedValue<number[]>([])
  const vs = useSharedValue<number[]>([])
  const now = useSharedValue(0)
  const clock = useFrameCallback(() => {
    now.value = Date.now()
  }, false)
  useEffect(() => {
    const t = Date.now()
    if (past.length) {
      ts.value = past.map((p) => p.t)
      vs.value = past.map((p) => p.v)
    } else {
      // until two ticks have arrived, draw a flat line from the left edge at the current price
      ts.value = head > 0 ? [t - windowMs] : []
      vs.value = head > 0 ? [head] : []
    }
    now.set(t)
  }, [past, head, windowMs, ts, vs, now])
  useEffect(() => {
    clock.setActive(active && !reduced)
    return () => clock.setActive(false)
  }, [active, reduced, clock])

  const pad = 10
  const w = Math.max(0, width)
  const geom = useDerivedValue(() =>
    liveLine(ts.value, vs.value, now.value, windowMs, headV.value, minV.value, maxV.value, w, height, pad),
  )
  const targetY = useDerivedValue(() => (target == null ? -20 : yFor(target, minV.value, maxV.value, height, pad)))
  const targetProps = useAnimatedProps(() => ({ y1: targetY.value, y2: targetY.value }))
  // the label sits just above the dashed line, or below it near the top edge
  const targetText = useAnimatedProps(() => ({ y: targetY.value < 18 ? targetY.value + 13 : targetY.value - 5 }))
  if (!(width > 0)) return null
  return (
    <Svg width={width} height={height} accessibilityLabel={`Live price chart, ${up ? 'up' : 'down'} vs start`}>
      <Defs>
        <Defs2 id={`${id}g`} color={colors.green} fill={0.28} />
        <Defs2 id={`${id}r`} color={colors.red} fill={0.28} />
      </Defs>
      {target != null ? (
        <>
          <ALine
            animatedProps={targetProps}
            x1={0}
            x2={w}
            stroke={colors.muted}
            strokeWidth={1}
            strokeDasharray="4 4"
            opacity={0.8}
          />
          <AText animatedProps={targetText} x={4} fill={colors.muted} fontSize={11} fontFamily={fonts.medium}>
            {targetLabel ?? ''}
          </AText>
        </>
      ) : null}
      {markers.map((m, i) => (
        <GuessLine
          key={`${m.label}-${i}`}
          marker={m}
          minV={minV}
          maxV={maxV}
          width={w}
          height={height}
          pad={pad}
          min={range.min}
          max={range.max}
          index={i}
        />
      ))}
      <DirectionalLayers geom={geom} dir={dir} pulse={pulse} id={id} bottom={height} strokeWidth={2.2} dot={3.6} />
    </Svg>
  )
}

const MARKER_COLORS = ['#8B7CFF', '#4F7CFF', '#E2B714', '#5CC8E6', '#C77DFF', '#F29E4C']

/** One member's guess: a thin dashed line across the chart with their name; pinned to the edge when off-chart. */
function GuessLine({
  marker,
  minV,
  maxV,
  width,
  height,
  pad,
  min,
  max,
  index,
}: {
  marker: GuessMarker
  minV: SharedValue<number>
  maxV: SharedValue<number>
  width: number
  height: number
  pad: number
  min: number
  max: number
  index: number
}) {
  const color = MARKER_COLORS[index % MARKER_COLORS.length]
  const y = useDerivedValue(() => {
    const v = Math.min(Math.max(marker.value, minV.value), maxV.value)
    return yFor(v, minV.value, maxV.value, height, pad)
  })
  const line = useAnimatedProps(() => ({ y1: y.value, y2: y.value }))
  const text = useAnimatedProps(() => ({ y: y.value < 16 ? y.value + 12 : y.value - 4 }))
  return (
    <>
      <ALine
        animatedProps={line}
        x1={0}
        x2={width}
        stroke={color}
        strokeWidth={1}
        strokeDasharray="2 5"
        opacity={0.9}
      />
      <AText animatedProps={text} x={width - 4} textAnchor="end" fill={color} fontSize={10.5} fontFamily={fonts.medium}>
        {markerText(marker, min, max)}
      </AText>
    </>
  )
}
