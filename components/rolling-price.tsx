import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated'
import { colors, fonts } from '@/constants/theme'
import { priceChars } from '@/lib/live'
import { Text } from './ui'

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']

/** One odometer column: the digits 0-9 stacked, slid so `digit` shows. Runs on the UI thread. */
function DigitColumn({
  digit,
  size,
  lineHeight,
  color,
  fontFamily,
  reduced,
  place,
}: {
  digit: number
  size: number
  lineHeight: number
  color: string
  fontFamily: string
  reduced: boolean
  /** Position from the right; lower digits start a touch earlier so the number ripples. */
  place: number
}) {
  const y = useSharedValue(-digit * lineHeight)
  useEffect(() => {
    y.value = reduced
      ? -digit * lineHeight
      : withDelay(
          Math.min(place, 6) * 18,
          withTiming(-digit * lineHeight, { duration: 620, easing: Easing.bezier(0.22, 1, 0.36, 1) }),
        )
  }, [digit, lineHeight, reduced, place, y])
  // a soft blur-like fade while the column is between digits
  const style = useAnimatedStyle(() => {
    const off = Math.abs(y.value / lineHeight - Math.round(y.value / lineHeight))
    return { transform: [{ translateY: y.value }], opacity: 1 - off * 0.5 }
  })
  const text = { fontSize: size, lineHeight, color, fontFamily, fontVariant: ['tabular-nums' as const] }
  return (
    <View style={{ height: lineHeight, overflow: 'hidden' }}>
      {/* invisible 0 gives the column its width */}
      <Text style={[text, { opacity: 0 }]}>0</Text>
      <Animated.View style={[StyleSheet.absoluteFill, style]}>
        {DIGITS.map((d) => (
          <Text key={d} style={[text, { height: lineHeight }]}>
            {d}
          </Text>
        ))}
      </Animated.View>
    </View>
  )
}

/**
 * A price whose digits roll like an odometer when it changes (Phantom-style). Symbols ($ , .)
 * stay still. With reduce-motion on, digits change without rolling.
 */
export function RollingPrice({
  text,
  size = 22,
  color = colors.text,
  weight = 'semibold',
}: {
  text: string
  size?: number
  color?: string
  weight?: 'medium' | 'semibold' | 'bold'
}) {
  const reduced = useReducedMotion()
  const lineHeight = Math.round(size * 1.25)
  const fontFamily = fonts[weight]
  const chars = priceChars(text)
  return (
    <View accessible accessibilityRole="text" accessibilityLabel={text} style={{ flexDirection: 'row' }}>
      {chars.map((c, i) => {
        // key from the right so columns keep their identity when the number grows
        const key = chars.length - i
        return c.digit === null ? (
          <Text key={key} style={{ fontSize: size, lineHeight, color, fontFamily }}>
            {c.ch}
          </Text>
        ) : (
          <DigitColumn
            key={key}
            digit={c.digit}
            size={size}
            lineHeight={lineHeight}
            color={color}
            fontFamily={fontFamily}
            reduced={reduced}
            place={key}
          />
        )
      })}
    </View>
  )
}
