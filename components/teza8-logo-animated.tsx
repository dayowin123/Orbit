import { useEffect, useId } from 'react'
import Animated, {
  Easing,
  SharedValue,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { BRAND, TEZA8_MARK } from '@/lib/brand'
import { Teza8Logo } from './teza8-logo'

const M = TEZA8_MARK
const ACircle = Animated.createAnimatedComponent(Circle)
const APath = Animated.createAnimatedComponent(Path)
const ARect = Animated.createAnimatedComponent(Rect)
const CIRC = M.rings.map((r) => 2 * Math.PI * r.r)

/** A full circle as a path that starts at 12 o'clock, so the stroke draws in from the top. */
function ringPath(cx: number, cy: number, r: number) {
  'worklet'
  return `M${cx} ${cy - r} a${r} ${r} 0 1 1 0 ${2 * r} a${r} ${r} 0 1 1 0 ${-2 * r}`
}

/** 0..1 slice of a timeline `t` between `a` and `b`. */
function seg(t: number, a: number, b: number) {
  'worklet'
  return Math.min(1, Math.max(0, (t - a) / (b - a)))
}
function easeOutCubic(x: number) {
  'worklet'
  return 1 - (1 - x) * (1 - x) * (1 - x)
}
/** Ease-out with a soft overshoot, then settle (back-out). */
function settle(x: number) {
  'worklet'
  const c1 = 1.25
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
}

export const LOGO_INTRO_MS = 1300

/** Intro: the white rings draw themselves, slide together and link, then the violet ring settles into its offset. */
function IntroRings({ t, background }: { t: SharedValue<number>; background: boolean }) {
  const ringProps = (i: number, a: number, b: number, rise: number) => {
    'worklet'
    const p = easeOutCubic(seg(t.value, a, b))
    const link = easeOutCubic(seg(t.value, a + 0.04, b + 0.06))
    const r = M.rings[i]
    return {
      d: ringPath(r.cx, r.cy + rise * (1 - link), r.r),
      strokeDashoffset: CIRC[i] * (1 - p),
      opacity: p > 0 ? 1 : 0,
    }
  }
  const w0 = useAnimatedProps(() => ringProps(0, 0.08, 0.45, -5))
  const w1 = useAnimatedProps(() => ringProps(1, 0.2, 0.6, 7))
  const knock = (i: number, rise: number) => {
    'worklet'
    const link = easeOutCubic(seg(t.value, i ? 0.24 : 0.12, i ? 0.66 : 0.51))
    return { cy: M.rings[i].cy + rise * (1 - link), opacity: seg(t.value, 0.5, 0.65) }
  }
  const k0 = useAnimatedProps(() => knock(0, -5))
  const k1 = useAnimatedProps(() => knock(1, 7))
  const violet = (i: number) => {
    'worklet'
    const p = seg(t.value, 0.55, 1)
    return { cx: M.rings[i].cx + M.offset * settle(p), opacity: Math.min(1, p * 2.5) }
  }
  const v0 = useAnimatedProps(() => violet(0))
  const v1 = useAnimatedProps(() => violet(1))
  return (
    <G fill="none">
      <ACircle animatedProps={v0} cy={M.rings[0].cy} r={M.rings[0].r} stroke={M.violet} strokeWidth={M.stroke} />
      <ACircle animatedProps={v1} cy={M.rings[1].cy} r={M.rings[1].r} stroke={M.violet} strokeWidth={M.stroke} />
      {background
        ? [k0, k1].map((p, i) => (
            <ACircle
              key={`k${i}`}
              animatedProps={p}
              cx={M.rings[i].cx}
              r={M.rings[i].r}
              stroke={M.knockout}
              strokeWidth={M.stroke + 4}
            />
          ))
        : null}
      {[w0, w1].map((p, i) => (
        <APath
          key={`w${i}`}
          animatedProps={p}
          stroke={M.white}
          strokeWidth={M.stroke}
          strokeLinecap="round"
          strokeDasharray={`${CIRC[i]} ${CIRC[i]}`}
        />
      ))}
    </G>
  )
}

/** Idle (Home header): the violet ring drifts in a slow orbit and a soft glint travels around it. */
function IdleRings({ p, background }: { p: SharedValue<number>; background: boolean }) {
  const violet = (i: number) => {
    'worklet'
    const a = p.value * Math.PI * 2
    return { cx: M.rings[i].cx + M.offset + Math.sin(a) * 1.1, cy: M.rings[i].cy + Math.cos(a) * 0.9 }
  }
  const v0 = useAnimatedProps(() => violet(0))
  const v1 = useAnimatedProps(() => violet(1))
  const glint = (i: number) => {
    'worklet'
    const a = p.value * Math.PI * 2
    // glow brightest mid-loop, fade at the seam
    return {
      cx: M.rings[i].cx + M.offset + Math.sin(a) * 1.1,
      cy: M.rings[i].cy + Math.cos(a) * 0.9,
      strokeDashoffset: -CIRC[i] * ((p.value * 2 + i * 0.35) % 1),
      strokeOpacity: 0.85 * Math.sin(Math.PI * ((p.value * 2) % 1)),
    }
  }
  const g0 = useAnimatedProps(() => glint(0))
  const g1 = useAnimatedProps(() => glint(1))
  return (
    <G fill="none">
      {[v0, v1].map((pp, i) => (
        <ACircle key={`v${i}`} animatedProps={pp} r={M.rings[i].r} stroke={M.violet} strokeWidth={M.stroke} />
      ))}
      {[g0, g1].map((pp, i) => (
        <ACircle
          key={`g${i}`}
          animatedProps={pp}
          r={M.rings[i].r}
          stroke={BRAND.offWhite}
          strokeWidth={M.stroke}
          strokeLinecap="round"
          strokeDasharray={`${(CIRC[i] * 0.16).toFixed(1)} ${CIRC[i].toFixed(1)}`}
        />
      ))}
      {M.rings.map((r, i) => (
        <Circle
          key={`k${i}`}
          cx={r.cx}
          cy={r.cy}
          r={r.r}
          stroke={background ? M.knockout : 'transparent'}
          strokeWidth={M.stroke + 4}
        />
      ))}
      {M.rings.map((r, i) => (
        <Circle key={`w${i}`} cx={r.cx} cy={r.cy} r={r.r} stroke={M.white} strokeWidth={M.stroke} />
      ))}
    </G>
  )
}

/**
 * The Teza8 mark, animated. `intro` (splash / first open): the two white rings draw themselves in,
 * slide together and link into the 8, then the violet shadow 8 slides out to its offset with a soft
 * settle. `idle` (Home header): the violet 8 drifts in a slow orbit with a glint running round it.
 * With reduce motion on, the still logo is drawn.
 */
export function AnimatedTeza8Logo({
  size = 32,
  background = true,
  variant = 'idle',
}: {
  size?: number
  background?: boolean
  variant?: 'intro' | 'idle'
}) {
  const reduced = useReducedMotion()
  const gid = `tz8a${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const t = useSharedValue(variant === 'intro' ? 0 : 1)
  const loop = useSharedValue(0)
  useEffect(() => {
    if (reduced) return
    if (variant === 'intro') {
      t.value = 0
      t.value = withTiming(1, { duration: LOGO_INTRO_MS, easing: Easing.linear })
    } else {
      loop.value = 0
      loop.value = withRepeat(withTiming(1, { duration: 7000, easing: Easing.linear }), -1, false)
    }
  }, [reduced, variant, t, loop])
  const tile = useAnimatedProps(() => {
    const p = easeOutCubic(seg(t.value, 0, 0.3))
    const s = 0.86 + 0.14 * p
    const o = 50 * (1 - s)
    return { opacity: p, x: o, y: o, width: 100 * s, height: 100 * s }
  })
  if (reduced) return <Teza8Logo size={size} background={background} />
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Teza8">
      <Defs>
        <LinearGradient id={gid} x1="0" y1="1" x2="1" y2="0">
          <Stop offset="0" stopColor={M.gradient[0]} />
          <Stop offset="0.5" stopColor={M.gradient[1]} />
          <Stop offset="1" stopColor={M.gradient[2]} />
        </LinearGradient>
      </Defs>
      {background ? <ARect animatedProps={tile} rx={24} fill={`url(#${gid})`} /> : null}
      {variant === 'intro' ? (
        <IntroRings t={t} background={background} />
      ) : (
        <IdleRings p={loop} background={background} />
      )}
    </Svg>
  )
}
