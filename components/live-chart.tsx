import { useEffect, useId, useMemo } from 'react'
import Animated, {
  Easing,
  SharedValue,
  useAnimatedProps,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Defs, Line, Path, RadialGradient, Stop, Text as SvgText } from 'react-native-svg'
import { colors, fonts } from '@/constants/theme'
import { LIVE_GLIDE_MS, liveLine, liveRange, tailLine, Tick, yFor } from '@/lib/live'
import { downsample } from '@/lib/sparkline'

const APath = Animated.createAnimatedComponent(Path)
const ACircle = Animated.createAnimatedComponent(Circle)
const ALine = Animated.createAnimatedComponent(Line)
const AText = Animated.createAnimatedComponent(SvgText)

type Geom = { d: string; x: number; y: number }

/** A shared value that glides to `target` (ease-out) on the UI thread. */
function useGlide(target: number, reduced: boolean, duration = LIVE_GLIDE_MS) {
  const v = useSharedValue(target)
  useEffect(() => {
    v.value = reduced ? target : withTiming(target, { duration, easing: Easing.out(Easing.cubic) })
  }, [target, reduced, duration, v])
  return v
}

/** Pulsing glow behind the end dot: a soft ring that grows and fades, forever, while mounted. */
function usePulse(reduced: boolean) {
  const p = useSharedValue(0)
  useEffect(() => {
    if (reduced) {
      p.value = 0
      return
    }
    p.value = withRepeat(
      withSequence(withTiming(1, { duration: 1400, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: 0 })),
      -1,
    )
  }, [reduced, p])
  return p
}

/** Glowing end dot: halo (pulsing), soft glow and the solid dot. */
function EndDot({
  geom,
  color,
  pulse,
  gradientId,
}: {
  geom: SharedValue<Geom>
  color: string
  pulse: SharedValue<number>
  gradientId: string
}) {
  const halo = useAnimatedProps(() => ({
    cx: geom.value.x,
    cy: geom.value.y,
    r: 4 + pulse.value * 9,
    opacity: 0.45 * (1 - pulse.value),
  }))
  const glow = useAnimatedProps(() => ({ cx: geom.value.x, cy: geom.value.y }))
  const dot = useAnimatedProps(() => ({ cx: geom.value.x, cy: geom.value.y }))
  return (
    <>
      <ACircle animatedProps={halo} fill={color} />
      <ACircle animatedProps={glow} r={9} fill={`url(#${gradientId})`} />
      <ACircle animatedProps={dot} r={3.5} fill={color} stroke={colors.bg} strokeWidth={1} />
    </>
  )
}

function Glow({ id, color }: { id: string; color: string }) {
  return (
    <RadialGradient id={id} cx="50%" cy="50%" r="50%">
      <Stop offset="0" stopColor={color} stopOpacity={0.55} />
      <Stop offset="1" stopColor={color} stopOpacity={0} />
    </RadialGradient>
  )
}

/**
 * Home market card line: the CoinGecko 7-day series with its last point following the live price.
 * When a new price arrives the tail glides to it and the end dot glows. All animation runs on the
 * phone (Reanimated, UI thread); no extra network calls are made here.
 */
export function LiveSparkline({
  values,
  live,
  width = 112,
  height = 34,
}: {
  values: number[]
  live: number | null
  width?: number
  height?: number
}) {
  const reduced = useReducedMotion()
  const gid = `g${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const base = useMemo(
    () =>
      downsample(
        values.filter((x) => Number.isFinite(x) && x > 0),
        48,
      ),
    [values],
  )
  const head = live ?? base[base.length - 1] ?? 0
  const range = useMemo(() => liveRange([...base, head]), [base, head])
  const color = base.length && head < base[0] ? colors.red : colors.green
  const headV = useGlide(head, reduced)
  const minV = useGlide(range.min, reduced, 600)
  const maxV = useGlide(range.max, reduced, 600)
  const pulse = usePulse(reduced)
  const pts = useSharedValue<number[]>(base)
  useEffect(() => {
    pts.value = base
  }, [base, pts])
  const pad = 4
  const geom = useDerivedValue(() => tailLine(pts.value, headV.value, minV.value, maxV.value, width, height, pad))
  const line = useAnimatedProps(() => ({ d: geom.value.d }))
  if (base.length < 2) return null
  return (
    <Svg width={width} height={height} accessibilityLabel="Live 7-day line">
      <Defs>
        <Glow id={gid} color={color} />
      </Defs>
      <APath
        animatedProps={line}
        fill="none"
        stroke={color}
        strokeWidth={1.6}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <EndDot geom={geom} color={color} pulse={pulse} gradientId={gid} />
    </Svg>
  )
}

/**
 * Up-or-Down round chart: the live price as a line that scrolls forward in time, with a glowing
 * pulsing head, and a dashed target line at the round's start price. Green above the target, red
 * below. Time advances on the UI thread every frame while `active`; prices arrive every ~2.5 s
 * and the head glides between them.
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
}: {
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
  const gid = `g${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const latest = ticks.length ? ticks[ticks.length - 1].v : fallback
  const head = latest ?? target ?? 0
  const past = useMemo(() => ticks.slice(0, -1), [ticks])
  const range = useMemo(() => liveRange([...past.map((p) => p.v), head], target), [past, head, target])
  const up = target == null || head >= target
  const color = up ? colors.green : colors.red

  const headV = useGlide(head, reduced)
  const minV = useGlide(range.min, reduced, 700)
  const maxV = useGlide(range.max, reduced, 700)
  const pulse = usePulse(reduced || !active)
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

  const pad = 8
  const w = Math.max(0, width)
  const geom = useDerivedValue(() =>
    liveLine(ts.value, vs.value, now.value, windowMs, headV.value, minV.value, maxV.value, w, height, pad),
  )
  const line = useAnimatedProps(() => ({ d: geom.value.d }))
  const targetY = useDerivedValue(() => (target == null ? -20 : yFor(target, minV.value, maxV.value, height, pad)))
  const targetProps = useAnimatedProps(() => ({ y1: targetY.value, y2: targetY.value }))
  // the label sits just above the dashed line, or below it near the top edge
  const targetText = useAnimatedProps(() => ({ y: targetY.value < 18 ? targetY.value + 13 : targetY.value - 5 }))
  if (!(width > 0)) return null
  return (
    <Svg width={width} height={height} accessibilityLabel="Live price chart">
      <Defs>
        <Glow id={gid} color={color} />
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
      <APath
        animatedProps={line}
        fill="none"
        stroke={color}
        strokeWidth={2.2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <EndDot geom={geom} color={color} pulse={pulse} gradientId={gid} />
    </Svg>
  )
}
