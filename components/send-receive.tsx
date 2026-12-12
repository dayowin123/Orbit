import * as Haptics from 'expo-haptics'
import { useIsFocused } from 'expo-router'
import { ReactNode, useEffect, useRef, useState } from 'react'
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  SharedValue,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Path } from 'react-native-svg'
import { colors, fonts } from '@/constants/theme'
import { Text } from './ui'
import { orbitPoint, receiveArrow, receivePose, sendArrow, sendPose } from '@/lib/send-motion'

const ACircle = Animated.createAnimatedComponent(Circle)
const APath = Animated.createAnimatedComponent(Path)

/** One lap of the small light round each button's ring. */
export const ORBIT_LAP_MS = 2000
export const SEND_FX_MS = 900
export const RECEIVE_FX_MS = 1250
const VIOLET = '#8F7BFF'

/** Loops the orbit clock while `running`; rests otherwise. */
function useOrbitClock(running: boolean) {
  const clock = useSharedValue(0)
  useEffect(() => {
    if (!running) {
      cancelAnimation(clock)
      return
    }
    clock.set(0)
    clock.set(withRepeat(withTiming(1, { duration: ORBIT_LAP_MS, easing: Easing.linear }), -1, false))
    return () => cancelAnimation(clock)
  }, [running, clock])
  return clock
}

/** Plays a one-shot 0 → 1 each time `trigger` changes (not on mount). */
function useFx(trigger: number, ms: number, enabled: boolean) {
  const p = useSharedValue(1)
  const first = useRef(trigger)
  useEffect(() => {
    if (trigger === first.current || !enabled) return
    p.set(0)
    p.set(withTiming(1, { duration: ms, easing: Easing.linear }))
  }, [trigger, ms, enabled, p])
  return p
}

/** Send's orbit light, riding the ring as it bumps. */
function SendOrbit({
  clock,
  show,
  p,
  color,
}: {
  clock: SharedValue<number>
  show: SharedValue<number>
  p: SharedValue<number>
  color: string
}) {
  const head = useAnimatedProps(() => {
    const o = orbitPoint(clock.value, 0, 9 * sendPose(p.value).ring, 0)
    return { cx: o.cx, cy: o.cy, opacity: 0.9 * o.vis * show.value }
  })
  const tail = useAnimatedProps(() => {
    const o = orbitPoint(clock.value, 0, 9 * sendPose(p.value).ring, 0.35)
    return { cx: o.cx, cy: o.cy, opacity: 0.35 * o.vis * show.value }
  })
  return (
    <>
      <ACircle animatedProps={head} r={1.4} fill={color} />
      <ACircle animatedProps={tail} r={1} fill={color} />
    </>
  )
}

/** One of the three shrinking rings that trail the launching arrow. */
function TrailRing({ k, p, color }: { k: number; p: SharedValue<number>; color: string }) {
  const props = useAnimatedProps(() => {
    const s = sendPose(p.value)
    const kp = s.q - k * 0.14
    const on = s.launching && kp > 0
    return {
      cx: on ? kp * 16 : 0,
      cy: on ? -kp * 16 : 0,
      opacity: on ? (0.55 - k * 0.13) * (1 - s.q * 0.6) : 0,
    }
  })
  return <ACircle animatedProps={props} r={3.6 - k * 0.8} fill="none" stroke={color} strokeWidth={1.2} />
}

/** Send icon: arrow in a ring with a light orbiting it; `trigger` plays the launch. */
export function SendGlyph({
  size = 22,
  color = '#FFFFFF',
  ringColor = 'rgba(255,255,255,0.55)',
  trigger = 0,
  running = true,
}: {
  size?: number
  color?: string
  ringColor?: string
  trigger?: number
  running?: boolean
}) {
  const reduced = useReducedMotion()
  const live = running && !reduced
  const clock = useOrbitClock(live)
  const p = useFx(trigger, SEND_FX_MS, !reduced)
  const show = useSharedValue(live ? 1 : 0)
  useEffect(() => {
    show.set(live ? 1 : 0)
  }, [live, show])
  const ring = useAnimatedProps(() => ({ r: 9 * sendPose(p.value).ring }))
  const arrow = useAnimatedProps(() => {
    const s = sendPose(p.value)
    return { d: sendArrow(s.ax, s.ay), opacity: s.ao }
  })
  return (
    <Svg width={size} height={size} viewBox="-12 -12 24 24" style={{ overflow: 'visible' }}>
      <ACircle animatedProps={ring} cx={0} cy={0} fill="none" stroke={ringColor} strokeWidth={1.6} />
      <SendOrbit clock={clock} show={show} p={p} color={color} />
      {[1, 2, 3].map((k) => (
        <TrailRing key={k} k={k} p={p} color={color} />
      ))}
      <APath
        animatedProps={arrow}
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  )
}

/** Receive icon: arrow drops into its ring; the ring lifts and a violet ring links under it into the 8. */
export function ReceiveGlyph({
  size = 22,
  color = '#F0F3FF',
  ringColor = 'rgba(240,243,255,0.5)',
  trigger = 0,
  running = true,
}: {
  size?: number
  color?: string
  ringColor?: string
  trigger?: number
  running?: boolean
}) {
  const reduced = useReducedMotion()
  const live = running && !reduced
  const clock = useOrbitClock(live)
  const p = useFx(trigger, RECEIVE_FX_MS, !reduced)
  const show = useSharedValue(live ? 1 : 0)
  useEffect(() => {
    show.set(live ? 1 : 0)
  }, [live, show])
  const top = useAnimatedProps(() => {
    const s = receivePose(p.value)
    return { cy: s.top, r: s.r1 }
  })
  const link = useAnimatedProps(() => {
    const s = receivePose(p.value)
    return { cy: s.r2cy, r: s.r2, opacity: s.r2o }
  })
  const arrow = useAnimatedProps(() => {
    const s = receivePose(p.value)
    return { d: receiveArrow(s.ay + s.top), opacity: s.ao }
  })
  return (
    <Svg width={size} height={size} viewBox="-12 -12 24 24" style={{ overflow: 'visible' }}>
      <ACircle animatedProps={top} cx={0} fill="none" stroke={ringColor} strokeWidth={1.6} />
      <ACircle animatedProps={link} cx={0} fill="none" stroke={VIOLET} strokeWidth={1.7} />
      <ReceiveOrbit clock={clock} show={show} p={p} color={color} />
      <APath
        animatedProps={arrow}
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  )
}

/** Receive's orbit light: half a lap behind Send, hidden while the 8 forms. */
function ReceiveOrbit({
  clock,
  show,
  p,
  color,
}: {
  clock: SharedValue<number>
  show: SharedValue<number>
  p: SharedValue<number>
  color: string
}) {
  const head = useAnimatedProps(() => {
    const o = orbitPoint(clock.value, 0.5, 9, 0)
    return { cx: o.cx, cy: o.cy, opacity: p.value >= 1 ? 0.9 * o.vis * show.value : 0 }
  })
  const tail = useAnimatedProps(() => {
    const o = orbitPoint(clock.value, 0.5, 9, 0.35)
    return { cx: o.cx, cy: o.cy, opacity: p.value >= 1 ? 0.35 * o.vis * show.value : 0 }
  })
  return (
    <>
      <ACircle animatedProps={head} r={1.4} fill={color} />
      <ACircle animatedProps={tail} r={1} fill={color} />
    </>
  )
}

/**
 * A pill button that squeezes on press, springs back with a ripple from its icon and a light haptic,
 * then plays its icon's animation. `onPress` runs a beat later so the motion is seen first.
 */
export function MotionButton({
  label,
  variant,
  height = 42,
  radius = 13,
  fontSize = 14,
  icon,
  onPress,
  disabled,
  accessibilityLabel,
  style,
  suffix,
  delayPress = 180,
}: {
  label: string
  variant: 'primary' | 'secondary'
  height?: number
  radius?: number
  fontSize?: number
  icon: (trigger: number) => ReactNode
  onPress: () => void
  disabled?: boolean
  accessibilityLabel?: string
  style?: StyleProp<ViewStyle>
  suffix?: ReactNode
  delayPress?: number
}) {
  const reduced = useReducedMotion()
  const scale = useSharedValue(1)
  const rip = useSharedValue(0)
  const [trigger, setTrigger] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  const body = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  const ripple = useAnimatedStyle(() => ({
    opacity: rip.value > 0 && rip.value < 1 ? 0.8 * (1 - rip.value) : 0,
    transform: [{ scale: 0.6 + 8.4 * rip.value }],
  }))
  const primary = variant === 'primary'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      style={[{ flex: 1 }, style]}
      onPressIn={() => {
        if (reduced) return
        scale.set(withTiming(0.955, { duration: 120 }))
      }}
      onPressOut={() => {
        if (reduced) return
        scale.set(withSpring(1, { damping: 14, stiffness: 260 }))
      }}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
        if (reduced) return onPress()
        rip.set(0)
        rip.set(
          withSequence(
            withTiming(0.001, { duration: 0 }),
            withTiming(1, { duration: 700, easing: Easing.bezier(0.2, 0.7, 0.3, 1) }),
          ),
        )
        setTrigger((t) => t + 1)
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(onPress, delayPress)
      }}
    >
      <Animated.View
        style={[
          s.btn,
          {
            height,
            borderRadius: radius,
            backgroundColor: primary ? colors.accent : '#20212A',
            borderColor: primary ? colors.accent : '#2C2D36',
            opacity: disabled ? 0.45 : 1,
          },
          body,
        ]}
      >
        <View style={s.row}>
          <View style={s.iconWrap}>
            <Animated.View pointerEvents="none" style={[s.rip, ripple]} />
            {icon(trigger)}
          </View>
          <Text style={{ fontSize, fontFamily: fonts.semibold, color: primary ? '#FFFFFF' : '#F0F3FF' }}>{label}</Text>
          {suffix}
        </View>
      </Animated.View>
    </Pressable>
  )
}

/** Home's compact Send / Receive pair inside the wallet card. Icons animate only while Home is in view. */
export function SendReceiveRow({ onSend, onReceive }: { onSend: () => void; onReceive: () => void }) {
  const focused = useIsFocused()
  return (
    <View style={s.pair}>
      <MotionButton
        label="Send"
        variant="primary"
        onPress={onSend}
        icon={(t) => <SendGlyph trigger={t} running={focused} />}
      />
      <MotionButton
        label="Receive"
        variant="secondary"
        onPress={onReceive}
        icon={(t) => <ReceiveGlyph trigger={t} running={focused} />}
      />
    </View>
  )
}

const s = StyleSheet.create({
  btn: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  iconWrap: { alignItems: 'center', justifyContent: 'center' },
  rip: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.55)',
  },
  pair: { flexDirection: 'row', gap: 8, marginTop: 12 },
})
