import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Defs, G, RadialGradient, Stop } from 'react-native-svg'
import { BRAND, TEZA8_MARK } from '@/lib/brand'

const M = TEZA8_MARK
const ACircle = Animated.createAnimatedComponent(Circle)

export type OrbState = 'idle' | 'listening' | 'thinking'

/** A 0..1 phase looping forever with `duration`. */
function useLoop(duration: number, run: boolean) {
  const v = useSharedValue(0)
  useEffect(() => {
    if (!run) {
      cancelAnimation(v)
      return
    }
    v.value = 0
    v.value = withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1, false)
  }, [duration, run, v])
  return v
}

/** Smoothly moves a 0/1 flag so state changes blend instead of snapping. */
function useBlend(on: boolean, ms = 380) {
  const v = useSharedValue(on ? 1 : 0)
  useEffect(() => {
    v.value = withTiming(on ? 1 : 0, { duration: ms, easing: Easing.inOut(Easing.quad) })
  }, [on, ms, v])
  return v
}

/**
 * Ask's Teza8 orb: the two linked rings of the 8 inside a soft aura.
 *  - idle: breathes slowly (scale + aura glow)
 *  - listening: ripples go out from the rings and the 8 pulses faster
 *  - thinking: the orb spins and the violet shadow 8 morphs around the white one
 * Everything runs on the UI thread; with reduce motion on, the orb is still.
 */
export function AskOrb({ size = 168, state = 'idle' }: { size?: number; state?: OrbState }) {
  const reduced = useReducedMotion()
  const breathe = useLoop(3600, !reduced)
  const ripple = useLoop(1500, !reduced && state === 'listening')
  const spin = useLoop(2400, !reduced && state === 'thinking')
  const listening = useBlend(state === 'listening')
  const thinking = useBlend(state === 'thinking')

  const body = useAnimatedStyle(() => {
    const b = Math.sin(breathe.value * Math.PI * 2)
    const scale = 1 + b * 0.03 * (1 - listening.value) + Math.sin(ripple.value * Math.PI * 2) * 0.035 * listening.value
    return { transform: [{ scale }, { rotate: `${spin.value * 360 * thinking.value}deg` }] }
  })
  const aura = useAnimatedProps(() => ({
    opacity: 0.55 + 0.2 * Math.sin(breathe.value * Math.PI * 2) + 0.25 * Math.max(listening.value, thinking.value),
  }))
  const wave = (offset: number) => {
    'worklet'
    const p = (ripple.value + offset) % 1
    return { r: 30 + p * 20, strokeOpacity: 0.6 * (1 - p) * listening.value }
  }
  const w1 = useAnimatedProps(() => wave(0))
  const w2 = useAnimatedProps(() => wave(0.33))
  const w3 = useAnimatedProps(() => wave(0.66))
  const violet = (i: number) => {
    'worklet'
    const a = spin.value * Math.PI * 2 + i * Math.PI
    const t = thinking.value
    return {
      cx: M.rings[i].cx + M.offset * (1 - t) + Math.cos(a) * M.offset * t,
      cy: M.rings[i].cy + Math.sin(a) * M.offset * t,
    }
  }
  const v0 = useAnimatedProps(() => violet(0))
  const v1 = useAnimatedProps(() => violet(1))
  const arc = useAnimatedProps(() => ({
    strokeDashoffset: -spin.value * 2 * Math.PI * 46,
    strokeOpacity: 0.8 * thinking.value,
  }))

  const label = state === 'listening' ? 'Listening' : state === 'thinking' ? 'Thinking' : 'Teza8 is ready'
  return (
    <View accessible accessibilityLabel={label} style={{ width: size, height: size }}>
      <Animated.View style={[{ width: size, height: size }, body]}>
        <Svg width={size} height={size} viewBox="0 0 100 100">
          <Defs>
            <RadialGradient id="orbAura" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={BRAND.violet} stopOpacity={0.55} />
              <Stop offset="0.55" stopColor={BRAND.blue} stopOpacity={0.18} />
              <Stop offset="1" stopColor={BRAND.blue} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient id="orbCore" cx="40%" cy="35%" r="70%">
              <Stop offset="0" stopColor="#2A2F6E" />
              <Stop offset="1" stopColor="#12142E" />
            </RadialGradient>
          </Defs>
          <ACircle animatedProps={aura} cx={50} cy={50} r={50} fill="url(#orbAura)" />
          <G fill="none">
            <ACircle animatedProps={w1} cx={50} cy={50} stroke={BRAND.blue} strokeWidth={1.2} />
            <ACircle animatedProps={w2} cx={50} cy={50} stroke={BRAND.blue} strokeWidth={1.2} />
            <ACircle animatedProps={w3} cx={50} cy={50} stroke={BRAND.violet} strokeWidth={1.2} />
          </G>
          <Circle cx={50} cy={50} r={31} fill="url(#orbCore)" stroke="#2C3270" strokeWidth={0.8} />
          <ACircle
            animatedProps={arc}
            cx={50}
            cy={50}
            r={46}
            fill="none"
            stroke={BRAND.green}
            strokeWidth={1.4}
            strokeLinecap="round"
            strokeDasharray="22 267"
          />
          {/* the 8, scaled into the core (mark is drawn in a 100 box) */}
          <G transform="translate(23.5 22) scale(0.55)" fill="none">
            <ACircle animatedProps={v0} r={M.rings[0].r} stroke={M.violet} strokeWidth={M.stroke} />
            <ACircle animatedProps={v1} r={M.rings[1].r} stroke={M.violet} strokeWidth={M.stroke} />
            {M.rings.map((r, i) => (
              <Circle key={`w${i}`} cx={r.cx} cy={r.cy} r={r.r} stroke={M.white} strokeWidth={M.stroke} />
            ))}
          </G>
        </Svg>
      </Animated.View>
    </View>
  )
}
