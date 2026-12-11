import { useFocusEffect } from 'expo-router'
import { ReactNode, useCallback, useEffect } from 'react'
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  interpolateColor,
  SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { Avatar } from './avatar'
import { BRAND } from '@/lib/brand'
import { greetingTokens } from '@/lib/greeting'
import { AVATAR_LOOP_MS, avatarPose, loopPhase } from '@/lib/motion-math'
import { colors, fonts } from '@/constants/theme'

/** Stagger step for entrance animations; 8 steps + 360 ms stay under ~900 ms. */
export const STAGGER_MS = 55
const ENTER_MS = 360
/** After a screen loses focus, wait for the navigation transition to finish before hiding its blocks. */
const RESET_AFTER_BLUR_MS = 450

/**
 * A 0 → 1 entrance progress that replays every time the screen gains focus (tab switch, coming
 * back from a pushed screen), not only on first mount. On blur it quietly resets to 0 once the
 * screen is off-screen, so the next focus starts from hidden. With reduce motion on it stays at 1.
 * Must be used inside a screen (it reads the screen's focus from navigation).
 */
export function useEntrance(delay: number, mode: number | 'spring' = ENTER_MS): SharedValue<number> {
  const reduced = useReducedMotion()
  const p = useSharedValue(reduced ? 1 : 0)
  useFocusEffect(
    useCallback(() => {
      cancelAnimation(p)
      if (reduced) {
        p.set(1)
        return
      }
      p.set(0)
      p.set(
        withDelay(
          delay,
          mode === 'spring'
            ? withSpring(1, { damping: 13, stiffness: 220 })
            : withTiming(1, { duration: mode, easing: Easing.out(Easing.cubic) }),
        ),
      )
      return () => {
        cancelAnimation(p)
        p.set(withDelay(RESET_AFTER_BLUR_MS, withTiming(0, { duration: 0 })))
      }
    }, [reduced, delay, mode, p]),
  )
  return p
}

/** Fades and slides a block up into place each time the screen is focused, `index` steps after the first. */
export function Reveal({
  index = 0,
  children,
  style,
}: {
  index?: number
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  const p = useEntrance(Math.min(index, 9) * STAGGER_MS)
  const a = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: (1 - p.value) * 14 }] }))
  return <Animated.View style={[style, a]}>{children}</Animated.View>
}

/** Pops a child (an avatar, the logo) in with a spring scale each time the screen is focused. */
export function PopIn({ delay = 0, children }: { delay?: number; children: ReactNode }) {
  const p = useEntrance(delay, 'spring')
  const a = useAnimatedStyle(() => ({
    opacity: Math.min(1, p.value * 2),
    transform: [{ scale: 0.4 + 0.6 * p.value }],
  }))
  return <Animated.View style={a}>{children}</Animated.View>
}

/** A soft ring that breathes out from behind a round child (the user's avatar), forever. */
export function PulseRing({
  size,
  color = colors.accent,
  children,
}: {
  size: number
  color?: string
  children: ReactNode
}) {
  const reduced = useReducedMotion()
  const p = useSharedValue(0)
  useEffect(() => {
    if (reduced) return
    p.value = withDelay(700, withRepeat(withTiming(1, { duration: 2400, easing: Easing.out(Easing.quad) }), -1, false))
  }, [reduced, p])
  const ring = useAnimatedStyle(() => ({
    opacity: 0.55 * (1 - p.value),
    transform: [{ scale: 1 + p.value * 0.32 }],
  }))
  return (
    <View style={{ width: size, height: size }}>
      {reduced ? null : (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { borderRadius: size / 2, borderWidth: 1.5, borderColor: color }, ring]}
        />
      )}
      {children}
    </View>
  )
}

/**
 * Makes a round child feel alive: a gentle continuous float, a playful wiggle every few seconds,
 * and (when `tappable`) a squash-and-bounce on tap. `subtle` is a smaller version for member
 * avatars; `index` staggers the loop so a row of avatars does not move in lockstep.
 * With reduce motion on the child stays still.
 */
export function Lively({
  size,
  subtle = false,
  index = 0,
  tappable = false,
  onPress,
  accessibilityLabel,
  children,
  style,
}: {
  size: number
  subtle?: boolean
  index?: number
  tappable?: boolean
  onPress?: () => void
  accessibilityLabel?: string
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  const reduced = useReducedMotion()
  const clock = useSharedValue(0)
  const tap = useSharedValue(1)
  const tilt = useSharedValue(0)
  useEffect(() => {
    if (reduced) return
    clock.value = 0
    clock.value = withRepeat(withTiming(1, { duration: AVATAR_LOOP_MS, easing: Easing.linear }), -1, false)
    return () => cancelAnimation(clock)
  }, [reduced, clock])
  const phase = loopPhase(index)
  const a = useAnimatedStyle(() => {
    const pose = reduced ? { dy: 0, rotate: 0 } : avatarPose(clock.value + phase, subtle)
    return {
      transform: [{ translateY: pose.dy * size }, { rotate: `${pose.rotate + tilt.value}deg` }, { scale: tap.value }],
    }
  })
  const bounce = () => {
    if (reduced) return
    tap.set(withSequence(withTiming(0.82, { duration: 90 }), withSpring(1, { damping: 5, stiffness: 320 })))
    tilt.set(
      withSequence(
        withTiming(-12, { duration: 70 }),
        withTiming(10, { duration: 90 }),
        withSpring(0, { damping: 6, stiffness: 260 }),
      ),
    )
  }
  const body = <Animated.View style={[style, a]}>{children}</Animated.View>
  if (!tappable && !onPress) return body
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={6}
      onPressIn={bounce}
      onPress={onPress}
    >
      {body}
    </Pressable>
  )
}

/** An avatar that floats, wiggles now and then, and bounces when tapped (see `Lively`). */
export function LivelyAvatar({
  id,
  size,
  ...rest
}: { id: number; size: number } & Omit<Parameters<typeof Lively>[0], 'children' | 'size'>) {
  return (
    <Lively size={size} {...rest}>
      <Avatar id={id} size={size} />
    </Lively>
  )
}

const greetStyle = (fontSize: number, lineHeight: number) => ({
  fontSize,
  lineHeight,
  fontFamily: fonts.semibold,
  letterSpacing: -0.4,
  color: colors.text,
})

/** One word of the greeting rising into place each time the screen is focused. */
function GreetWord({
  text,
  delay,
  fontSize,
  lineHeight,
}: {
  text: string
  delay: number
  fontSize: number
  lineHeight: number
}) {
  const p = useEntrance(delay, 340)
  const a = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: (1 - p.value) * 10 }] }))
  return <Animated.Text style={[greetStyle(fontSize, lineHeight), a]}>{text}</Animated.Text>
}

/**
 * The name: rises in, then its colour sweeps text → white → blue → violet and rests violet.
 * It is one ordinary Text whose colour animates, so the layout is the phone's own text layout and
 * no letter can be clipped (the old SVG-masked version cut off the last letter on Android).
 */
function GreetName({
  text,
  delay,
  fontSize,
  lineHeight,
}: {
  text: string
  delay: number
  fontSize: number
  lineHeight: number
}) {
  const p = useEntrance(delay, 340)
  const sweep = useEntrance(delay + 200, 1000)
  const a = useAnimatedStyle(() => ({
    opacity: p.value,
    transform: [{ translateY: (1 - p.value) * 10 }],
    color: interpolateColor(sweep.value, [0, 0.35, 0.65, 1], [colors.text, BRAND.offWhite, BRAND.blue, BRAND.violet]),
  }))
  return (
    <Animated.Text
      numberOfLines={1}
      ellipsizeMode="tail"
      style={[greetStyle(fontSize, lineHeight), { flexShrink: 1, paddingRight: 2 }, a]}
    >
      {text}
    </Animated.Text>
  )
}

/**
 * "Good morning, Bromo": each word rises and fades in one after another, then a colour sweep runs
 * across the name and leaves it violet. Replays every time the screen is focused.
 */
export function AnimatedGreeting({
  prefix,
  name,
  fontSize = 22,
  lineHeight = 28,
}: {
  prefix: string
  name?: string
  fontSize?: number
  lineHeight?: number
}) {
  const tokens = greetingTokens(prefix, name)
  const label = tokens.map((t) => t.text).join('')
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={label}
      style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end' }}
    >
      {tokens.map((tk, i) =>
        tk.isName ? (
          <GreetName key="name" text={tk.text} delay={i * 70} fontSize={fontSize} lineHeight={lineHeight} />
        ) : (
          <GreetWord
            key={`${i}-${tk.text}`}
            text={tk.text}
            delay={i * 70}
            fontSize={fontSize}
            lineHeight={lineHeight}
          />
        ),
      )}
    </View>
  )
}

/**
 * Draws a chart in from left to right each time its screen is focused (the line, its fill and the
 * pulsing dot appear as the reveal passes). Instant with reduce motion on.
 */
export function DrawIn({
  width,
  height,
  delay = 0,
  duration = 1100,
  children,
}: {
  width: number
  height: number
  delay?: number
  duration?: number
  children: ReactNode
}) {
  const p = useEntrance(delay, duration)
  const a = useAnimatedStyle(() => ({ width: Math.max(0, Math.min(1, p.value)) * width }))
  return (
    <Animated.View style={[{ height, overflow: 'hidden' }, a]}>
      <View style={{ width, height }}>{children}</View>
    </Animated.View>
  )
}
