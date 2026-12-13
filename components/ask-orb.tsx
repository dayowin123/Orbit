import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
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
import { colors } from '@/constants/theme'
import { BRAND } from '@/lib/brand'
import { MARK_LOOP_MS } from '@/lib/motion-math'
import { AnimatedTeza8Logo } from './teza8-logo-animated'

const ACircle = Animated.createAnimatedComponent(Circle)

export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking'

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
 * Ask's big 8: the same living Teza8 mark as everywhere else (AnimatedTeza8Logo: it floats, the two
 * rings split, snap back with overshoot and the icon shakes), large, on a quiet round base.
 *  - idle: the mark's normal loop and a faint breathing light behind it
 *  - listening: soft rings ripple out
 *  - thinking: the loop runs faster and a thin arc circles the base
 *  - speaking: the mark pulses with the voice and green rings ripple out
 * `active` false rests the 8 (screen not focused). With reduce motion on, everything is still.
 */
export function AskOrb({
  size = 168,
  state = 'idle',
  active = true,
}: {
  size?: number
  state?: OrbState
  active?: boolean
}) {
  const reduced = useReducedMotion()
  const run = !reduced && active
  const breathe = useLoop(3600, run)
  const ripple = useLoop(state === 'speaking' ? 900 : 1500, run && (state === 'listening' || state === 'speaking'))
  const spin = useLoop(1600, run && state === 'thinking')
  const listening = useBlend(state === 'listening')
  const thinking = useBlend(state === 'thinking')
  const speaking = useBlend(state === 'speaking')

  const aura = useAnimatedProps(() => ({
    opacity:
      0.5 +
      0.18 * Math.sin(breathe.value * Math.PI * 2) +
      0.3 * Math.max(listening.value, thinking.value, speaking.value),
  }))
  const wave = (offset: number, on: number) => {
    'worklet'
    const p = (ripple.value + offset) % 1
    return { r: 34 + p * 15, strokeOpacity: 0.5 * (1 - p) * on }
  }
  const w1 = useAnimatedProps(() => wave(0, listening.value))
  const w2 = useAnimatedProps(() => wave(0.5, listening.value))
  const s1 = useAnimatedProps(() => wave(0.25, speaking.value))
  const s2 = useAnimatedProps(() => wave(0.75, speaking.value))
  const arc = useAnimatedProps(() => ({
    strokeDashoffset: -spin.value * 2 * Math.PI * 36,
    strokeOpacity: 0.9 * thinking.value,
  }))
  const lift = useAnimatedStyle(() => ({
    transform: [
      {
        scale:
          1 +
          Math.sin(ripple.value * Math.PI * 2) * 0.03 * listening.value +
          Math.abs(Math.sin(ripple.value * Math.PI * 2)) * 0.06 * speaking.value,
      },
    ],
  }))

  const label =
    state === 'listening'
      ? 'Listening'
      : state === 'thinking'
        ? 'Thinking'
        : state === 'speaking'
          ? 'Speaking'
          : 'Teza8'
  const mark = Math.round(size * 0.46)
  return (
    <View accessible accessibilityLabel={label} style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id="askAura" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={BRAND.violet} stopOpacity={0.32} />
            <Stop offset="0.6" stopColor={BRAND.blue} stopOpacity={0.1} />
            <Stop offset="1" stopColor={BRAND.blue} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <ACircle animatedProps={aura} cx={50} cy={50} r={50} fill="url(#askAura)" />
        <G fill="none">
          <ACircle animatedProps={w1} cx={50} cy={50} stroke={BRAND.blue} strokeWidth={0.8} />
          <ACircle animatedProps={w2} cx={50} cy={50} stroke={BRAND.violet} strokeWidth={0.8} />
          <ACircle animatedProps={s1} cx={50} cy={50} stroke={BRAND.green} strokeWidth={0.8} />
          <ACircle animatedProps={s2} cx={50} cy={50} stroke={BRAND.blue} strokeWidth={0.8} />
        </G>
        <Circle cx={50} cy={50} r={33} fill={colors.card} stroke={colors.border} strokeWidth={0.6} />
        <ACircle
          animatedProps={arc}
          cx={50}
          cy={50}
          r={36}
          fill="none"
          stroke={BRAND.violet}
          strokeWidth={1.1}
          strokeLinecap="round"
          strokeDasharray="20 206"
        />
      </Svg>
      <Animated.View style={[StyleSheet.absoluteFill, styles.center, lift]} pointerEvents="none">
        <AnimatedTeza8Logo
          size={mark}
          background={false}
          paused={!active}
          loopMs={state === 'thinking' ? MARK_LOOP_MS / 2 : MARK_LOOP_MS}
        />
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({ center: { alignItems: 'center', justifyContent: 'center' } })
