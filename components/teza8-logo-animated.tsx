import { useEffect, useId, useState } from 'react'
import { useIsFocused } from 'expo-router'
import Animated, {
  cancelAnimation,
  Easing,
  SharedValue,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { TEZA8_MARK } from '@/lib/brand'
import { easeOutCubic, MARK_LOOP_MS, MARK_SPLIT, markPose, seg } from '@/lib/motion-math'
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

type Layer = 'violet' | 'knockout' | 'white'

/** One ring of one layer, riding the loop: ring 0 (top) moves up and ring 1 (bottom) moves down as the 8 splits. */
function LoopRing({ i, layer, clock, phase }: { i: 0 | 1; layer: Layer; clock: SharedValue<number>; phase: number }) {
  const r = M.rings[i]
  const dir = i === 0 ? -1 : 1
  const props = useAnimatedProps(() => ({ cy: r.cy + dir * MARK_SPLIT * markPose(clock.value + phase).sep }))
  return (
    <ACircle
      animatedProps={props}
      cx={layer === 'violet' ? r.cx + M.offset : r.cx}
      r={r.r}
      stroke={layer === 'violet' ? M.violet : layer === 'knockout' ? M.knockout : M.white}
      strokeWidth={layer === 'knockout' ? M.stroke + 4 : M.stroke}
    />
  )
}

/** The 8 as two stacked rings (white over a violet shadow), drawn in back-to-front order. */
function LoopRings({ clock, phase, background }: { clock: SharedValue<number>; phase: number; background: boolean }) {
  const layers: Layer[] = background ? ['violet', 'knockout', 'white'] : ['violet', 'white']
  return (
    <G fill="none">
      {layers.flatMap((layer) =>
        ([0, 1] as const).map((i) => <LoopRing key={`${layer}${i}`} i={i} layer={layer} clock={clock} phase={phase} />),
      )}
    </G>
  )
}

/**
 * The Teza8 mark, alive. Use it everywhere the 8 logo appears.
 *
 * Loop (every ~5 s while mounted): the icon floats up and down; then the two rings of the 8 pull
 * apart (top ring up, bottom ring down) with a little wobble, hold, and snap back together on a
 * spring, and the whole icon shakes and squashes from the impact.
 * `intro` (splash): the rings first draw themselves in and link, then the loop takes over.
 * `phase` (0..1) shifts where in the loop it starts; by default the first split comes about 1 s in.
 * `paused` rests the 8 (used to stop the loop while its screen is not in view, see FocusedTeza8Logo);
 * `loopMs` speeds the loop up (Ask's orb while thinking). Any size works, from 18 px to the big orb.
 * With reduce motion on, the still logo is drawn.
 */
export function AnimatedTeza8Logo({
  size = 32,
  background = true,
  variant = 'idle',
  phase = 0.35,
  paused = false,
  loopMs = MARK_LOOP_MS,
}: {
  size?: number
  background?: boolean
  variant?: 'intro' | 'idle'
  phase?: number
  paused?: boolean
  loopMs?: number
}) {
  const reduced = useReducedMotion()
  const gid = `tz8a${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const t = useSharedValue(variant === 'intro' ? 0 : 1)
  const clock = useSharedValue(0)
  const [introDone, setIntroDone] = useState(variant !== 'intro')
  useEffect(() => {
    if (reduced) return
    if (paused) {
      cancelAnimation(clock)
      clock.value = 0
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const loop = withRepeat(withTiming(1, { duration: loopMs, easing: Easing.linear }), -1, false)
    clock.value = 0
    if (variant === 'intro') {
      t.value = 0
      t.value = withTiming(1, { duration: LOGO_INTRO_MS, easing: Easing.linear })
      clock.value = withDelay(LOGO_INTRO_MS, loop)
      timer = setTimeout(() => setIntroDone(true), LOGO_INTRO_MS)
    } else {
      clock.value = loop
    }
    return () => {
      if (timer) clearTimeout(timer)
      cancelAnimation(clock)
    }
  }, [reduced, variant, t, clock, paused, loopMs])
  const tile = useAnimatedProps(() => {
    const p = easeOutCubic(seg(t.value, 0, 0.3))
    const s = 0.86 + 0.14 * p
    const o = 50 * (1 - s)
    return { opacity: p, x: o, y: o, width: 100 * s, height: 100 * s }
  })
  // whole icon: float, wobble, impact shake and squash (plus a knock when the intro rings link)
  const body = useAnimatedStyle(() => {
    const pose = markPose(clock.value + (variant === 'intro' ? 0.55 : phase))
    const k = seg(t.value, 0.5, 0.85)
    const knock = t.value < 1 ? Math.sin(k * Math.PI * 4) * 7 * (1 - k) : 0
    return {
      transform: [
        { translateX: pose.dx * size },
        { translateY: pose.dy * size },
        { rotate: `${pose.rotate + knock}deg` },
        { scale: pose.scale },
      ],
    }
  })
  if (reduced) return <Teza8Logo size={size} background={background} />
  return (
    <Animated.View style={[{ width: size, height: size }, body]}>
      <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Teza8">
        <Defs>
          <LinearGradient id={gid} x1="0" y1="1" x2="1" y2="0">
            <Stop offset="0" stopColor={M.gradient[0]} />
            <Stop offset="0.5" stopColor={M.gradient[1]} />
            <Stop offset="1" stopColor={M.gradient[2]} />
          </LinearGradient>
        </Defs>
        {background ? <ARect animatedProps={tile} rx={24} fill={`url(#${gid})`} /> : null}
        {introDone ? (
          <LoopRings clock={clock} phase={variant === 'intro' ? 0.55 : phase} background={background} />
        ) : (
          <IntroRings t={t} background={background} />
        )}
      </Svg>
    </Animated.View>
  )
}

/**
 * The living 8 inside a screen: loops while its screen is focused and rests when another tab or
 * screen is on top (saves battery, and the split replays as you come back). Needs navigation, so
 * the splash (outside the navigator) uses AnimatedTeza8Logo directly.
 */
export function FocusedTeza8Logo(props: Omit<Parameters<typeof AnimatedTeza8Logo>[0], 'paused'>) {
  const focused = useIsFocused()
  return <AnimatedTeza8Logo {...props} paused={!focused} />
}
