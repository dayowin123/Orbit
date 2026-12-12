import { useRouter } from 'expo-router'
import { ReactNode, useCallback, useEffect, useRef } from 'react'
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors, fonts } from '@/constants/theme'
import { useKeyboard } from '@/services/keyboard'
import { Icon } from './icon'
import { Text } from './ui'

export const SHEET_BG = '#111216'

/**
 * Bottom sheet for a transparent-modal route (Send, Receive): the screen behind dims, the sheet
 * slides up from the bottom, and closing slides it back down before the route pops. The sheet
 * rides above the keyboard; with scroll={false} the child lays out its own pinned footer.
 */
export function Sheet({
  title,
  children,
  onClosed,
  scroll = true,
}: {
  title: string
  children: ReactNode
  onClosed?: () => void
  /** false: the child fills the sheet and lays out its own scroll area and pinned footer. */
  scroll?: boolean
}) {
  const router = useRouter()
  const reduced = useReducedMotion()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const kb = useKeyboard()
  const p = useSharedValue(reduced ? 1 : 0)
  useEffect(() => {
    if (!reduced) p.set(withTiming(1, { duration: 420, easing: Easing.bezier(0.2, 0.85, 0.25, 1) }))
  }, [reduced, p])

  const closing = useRef(false)
  const pop = useCallback(() => {
    onClosed?.()
    if (router.canGoBack()) router.back()
    else router.replace('/')
  }, [router, onClosed])
  const close = useCallback(() => {
    if (closing.current) return
    closing.current = true
    if (reduced) return pop()
    p.set(withTiming(0, { duration: 260, easing: Easing.in(Easing.cubic) }))
    setTimeout(pop, 250)
  }, [reduced, p, pop])

  const dim = useAnimatedStyle(() => ({ opacity: p.value }))
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - p.value) * height }] }))
  const top = kb.height ? insets.top + 12 : Math.max(insets.top + 72, Math.round(height * 0.27))

  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, sh.dim, dim]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close" />
      </Animated.View>
      <Animated.View style={[sh.sheet, { top, bottom: kb.height }, slide]}>
        <View style={sh.grab} />
        <View style={sh.head}>
          <Text style={sh.title} accessibilityRole="header">
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={6}
            onPress={close}
            style={({ pressed }) => [sh.close, pressed && { opacity: 0.7 }]}
          >
            <Icon name="close" size={15} color="#B5B8C4" />
          </Pressable>
        </View>
        {scroll ? (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: 16 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={{ flex: 1 }}>{children}</View>
        )}
      </Animated.View>
    </View>
  )
}

const sh = StyleSheet.create({
  dim: { backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: SHEET_BG,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  grab: { width: 38, height: 4, borderRadius: 2, backgroundColor: '#2C2D36', alignSelf: 'center', marginBottom: 12 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  title: { fontSize: 19, fontFamily: fonts.semibold, letterSpacing: -0.3, color: colors.text },
  close: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
})

/** Space under a sheet's pinned footer: the gesture bar when the keyboard is closed, a small gap above it when open. */
export function useSheetBottomPad() {
  const insets = useSafeAreaInsets()
  const kb = useKeyboard()
  return kb.height ? 10 : Math.max(insets.bottom, 12) + 8
}
