import { ReactNode, useEffect, useId, useState } from 'react'
import { StyleProp, StyleSheet, Text as RNText, View, ViewStyle } from 'react-native'
import Animated, {
  Easing,
  FadeInUp,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated'
import Svg, { ClipPath, Defs, LinearGradient, Rect, Stop, Text as SvgText } from 'react-native-svg'
import { BRAND } from '@/lib/brand'
import { colors, fonts } from '@/constants/theme'

const ARect = Animated.createAnimatedComponent(Rect)

/** Stagger step for entrance animations; 8 steps + 360 ms stay under ~900 ms. */
export const STAGGER_MS = 55
const ENTER_MS = 360

/**
 * Fades and slides a block up into place when it first mounts, `index` steps after the first.
 * Runs on the UI thread (Reanimated layout animation) and is skipped with reduce motion on.
 */
export function Reveal({
  index = 0,
  children,
  style,
}: {
  index?: number
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  return (
    <Animated.View
      entering={FadeInUp.delay(index * STAGGER_MS)
        .duration(ENTER_MS)
        .easing(Easing.out(Easing.cubic))
        .withInitialValues({ opacity: 0, transform: [{ translateY: 14 }] })}
      style={style}
    >
      {children}
    </Animated.View>
  )
}

/** Pops a child (an avatar) in with a spring scale. */
export function PopIn({ delay = 0, children }: { delay?: number; children: ReactNode }) {
  return <Animated.View entering={ZoomIn.delay(delay).springify().damping(13).stiffness(220)}>{children}</Animated.View>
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

/** Name drawn through an SVG clip with a brand gradient that sweeps across it once, then rests blue to violet. */
function GradientName({
  text,
  fontSize,
  lineHeight,
  delay,
}: {
  text: string
  fontSize: number
  lineHeight: number
  delay: number
}) {
  const reduced = useReducedMotion()
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const [w, setW] = useState(0)
  const sweep = useSharedValue(reduced ? 1 : 0)
  useEffect(() => {
    if (!w) return
    sweep.value = reduced ? 1 : withDelay(delay, withTiming(1, { duration: 1000, easing: Easing.inOut(Easing.cubic) }))
  }, [w, reduced, delay, sweep])
  const rect = useAnimatedProps(() => ({ x: -2 * w * sweep.value }))
  const baseline = (lineHeight - fontSize * 1.21) / 2 + fontSize * 0.97
  const textStyle = { fontSize, lineHeight, fontFamily: fonts.semibold, letterSpacing: -0.4 }
  return (
    <View>
      {/* measures the name; invisible, the SVG below draws it */}
      <RNText
        style={[textStyle, { opacity: 0, color: colors.text }]}
        onLayout={(e) => setW(Math.ceil(e.nativeEvent.layout.width))}
        accessible={false}
      >
        {text}
      </RNText>
      {w ? (
        <Svg width={w + 2} height={lineHeight} style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id={`gn${uid}`} x1="0" y1="0" x2={w * 3} y2="0" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={colors.text} />
              <Stop offset="0.36" stopColor={colors.text} />
              <Stop offset="0.5" stopColor={BRAND.offWhite} />
              <Stop offset="0.6" stopColor={BRAND.blue} />
              <Stop offset="1" stopColor={BRAND.violet} />
            </LinearGradient>
            <ClipPath id={`gc${uid}`}>
              <SvgText x={0} y={baseline} fontSize={fontSize} fontFamily={fonts.semibold} letterSpacing={-0.4}>
                {text}
              </SvgText>
            </ClipPath>
          </Defs>
          <ARect
            animatedProps={rect}
            y={0}
            width={w * 3}
            height={lineHeight}
            fill={`url(#gn${uid})`}
            clipPath={`url(#gc${uid})`}
          />
        </Svg>
      ) : null}
    </View>
  )
}

/**
 * "Good morning, Bromo": each word rises and fades in one after another, then a brand gradient
 * sweeps across the name and leaves it blue-to-violet.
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
  const words = prefix.split(' ').filter(Boolean)
  const label = name ? `${prefix}, ${name}` : prefix
  const style = { fontSize, lineHeight, fontFamily: fonts.semibold, letterSpacing: -0.4, color: colors.text }
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={label}
      style={{ flexDirection: 'row', flexWrap: 'wrap' }}
    >
      {words.map((wd, i) => (
        <Animated.Text
          key={`${i}-${wd}`}
          entering={FadeInUp.delay(i * 70)
            .duration(340)
            .withInitialValues({ opacity: 0, transform: [{ translateY: 10 }] })}
          style={style}
        >
          {wd}
          {i < words.length - 1 || name ? (i === words.length - 1 ? ', ' : ' ') : ''}
        </Animated.Text>
      ))}
      {name ? (
        <Animated.View
          entering={FadeInUp.delay(words.length * 70)
            .duration(340)
            .withInitialValues({ opacity: 0, transform: [{ translateY: 10 }] })}
        >
          <GradientName text={name} fontSize={fontSize} lineHeight={lineHeight} delay={words.length * 70 + 200} />
        </Animated.View>
      ) : null}
    </View>
  )
}
