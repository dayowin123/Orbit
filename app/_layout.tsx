import { Stack, useRouter } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useRef, useState } from 'react'
import { AppState, StyleSheet } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated'
import { routeForAppUrl } from '@/lib/deeplink'
import * as Notifications from 'expo-notifications'
import { useFonts } from 'expo-font'
import { AppProviders } from '@/components/app-providers'
import { colors, fonts } from '@/constants/theme'
import { useCircles, useLabels, useWalletAddress } from '@/services/hooks'
import {
  ensureNotificationPermission,
  hasNotificationPermission,
  scheduleCircleReminders,
} from '@/services/notifications'
import { checkPaymentsAuto, registerBackgroundTask } from '@/services/background'
import { checkNewPredictionsAuto } from '@/services/predict-watch'
import { checkAlerts } from '@/services/alerts'
import { checkMoneyReceived } from '@/services/money-watch'
import { markAppOpened, maybeAskNudgePermission } from '@/services/nudges'
import { refreshWidget } from '@/widget/update'
import { ensureTeza8Wallet, loadTeza8Wallet, markBackupShown } from '@/services/teza8-wallet'
import { useQueryClient } from '@tanstack/react-query'
import { AnimatedTeza8Logo, LOGO_INTRO_MS } from '@/components/teza8-logo-animated'
import { Teza8Wordmark } from '@/components/teza8-logo'

/**
 * Inter is bundled (assets/fonts, SIL OFL) and also embedded at build time by the expo-font config
 * plugin, so every label uses it even on phones whose system font is a handwriting style.
 */
const FONT_FILES = {
  [fonts.regular]: require('../assets/fonts/Inter_400Regular.ttf'),
  [fonts.medium]: require('../assets/fonts/Inter_500Medium.ttf'),
  [fonts.semibold]: require('../assets/fonts/Inter_600SemiBold.ttf'),
  [fonts.bold]: require('../assets/fonts/Inter_700Bold.ttf'),
}

/** Send and Receive open as sheets over the screen behind (the sheet draws its own dim and slide). */
const SHEET_ROUTE = {
  headerShown: false,
  presentation: 'transparentModal',
  animation: 'none',
  contentStyle: { backgroundColor: 'transparent' },
} as const

export default function RootLayout() {
  const [loaded, error] = useFonts(FONT_FILES)
  if (!loaded && !error) return null
  return (
    <AppProviders>
      <Boot />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
          headerTitleStyle: { fontFamily: fonts.semibold, fontSize: 17 },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="circle/new" options={{ title: 'New Circle' }} />
        <Stack.Screen name="circle/[id]" options={{ title: 'Circle', headerShown: false }} />
        <Stack.Screen name="join" options={{ title: 'Join a Circle' }} />
        <Stack.Screen name="confirm" options={{ title: 'Confirm payment', presentation: 'modal' }} />
        <Stack.Screen name="scan" options={{ title: 'Scan QR' }} />
        <Stack.Screen name="prices" options={{ title: 'Prices' }} />
        <Stack.Screen name="coin/[id]" options={{ title: 'Coin' }} />
        <Stack.Screen name="token/[address]" options={{ title: 'Token check' }} />
        <Stack.Screen name="convert" options={{ title: 'Convert' }} />
        <Stack.Screen name="profile" options={{ title: 'Profile', headerShown: false }} />
        <Stack.Screen name="send" options={SHEET_ROUTE} />
        <Stack.Screen name="receive" options={SHEET_ROUTE} />
        <Stack.Screen name="topup" options={SHEET_ROUTE} />
        <Stack.Screen name="activity" options={{ title: 'Activity' }} />
        <Stack.Screen name="wallet-backup" options={{ title: 'Back up Teza8 Wallet' }} />
        <Stack.Screen name="circle/edit" options={{ title: 'Edit Circle' }} />
      </Stack>
      <IntroSplash />
      <StatusBar style="light" />
    </AppProviders>
  )
}

/**
 * First-open intro, right after the native splash: the Teza8 rings draw themselves in and link,
 * the violet shadow settles, the wordmark rises, then the overlay fades away (about 1.9 s in all;
 * touches pass through). Skipped with reduce motion on.
 */
function IntroSplash() {
  const reduced = useReducedMotion()
  const [done, setDone] = useState(false)
  const fade = useSharedValue(1)
  const word = useSharedValue(0)
  useEffect(() => {
    if (reduced) return
    word.value = withDelay(LOGO_INTRO_MS * 0.55, withTiming(1, { duration: 480, easing: Easing.out(Easing.cubic) }))
    fade.value = withDelay(LOGO_INTRO_MS + 220, withTiming(0, { duration: 340, easing: Easing.in(Easing.quad) }))
    const t = setTimeout(() => setDone(true), LOGO_INTRO_MS + 620)
    return () => clearTimeout(t)
  }, [reduced, word, fade])
  const overlay = useAnimatedStyle(() => ({ opacity: fade.value }))
  const wordStyle = useAnimatedStyle(() => ({
    opacity: word.value,
    transform: [{ translateY: (1 - word.value) * 10 }],
  }))
  if (done || reduced) return null
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, intro.overlay, overlay]}>
      <AnimatedTeza8Logo size={104} variant="intro" />
      <Animated.View style={wordStyle}>
        <Teza8Wordmark size={28} />
      </Animated.View>
    </Animated.View>
  )
}

const intro = StyleSheet.create({
  overlay: { backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', gap: 18, zIndex: 10 },
})

/** Side effects: permissions, reminders, background task, widget refresh, notification taps. */
function Boot() {
  const router = useRouter()
  const address = useWalletAddress()
  const { circles } = useCircles()
  const { labels } = useLabels()
  const qc = useQueryClient()

  // Teza8 Wallet: created on the first run after Phantom connects; the backup screen opens once.
  useEffect(() => {
    if (!address) return
    let alive = true
    const t = setTimeout(() => {
      ensureTeza8Wallet()
        .then(() => loadTeza8Wallet())
        .then(async (w) => {
          qc.invalidateQueries({ queryKey: ['teza8-wallet'] })
          if (alive && !w.backedUp && !w.backupShown) {
            await markBackupShown()
            router.push('/wallet-backup?first=1')
          }
        })
        .catch(() => {})
    }, 1200)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [address, qc, router])

  const handled = useRef<string | null>(null)
  useEffect(() => {
    registerBackgroundTask().catch(() => {})
    // Price alerts are also checked every time Teza8 opens (the background task covers the rest).
    checkAlerts().catch(() => {})
    const open = (r: Notifications.NotificationResponse | null) => {
      if (!r || handled.current === r.notification.request.identifier) return
      handled.current = r.notification.request.identifier
      const url = r.notification.request.content.data?.url
      if (typeof url !== 'string') return
      // teza8:// links, plus orbit:// from notifications scheduled by older builds.
      const route = routeForAppUrl(url)
      if (route) router.push(route as never)
    }
    // a tap that launched the app from a closed state (smart nudges, reminders)
    Notifications.getLastNotificationResponseAsync()
      .then(open)
      .catch(() => {})
    const sub = Notifications.addNotificationResponseReceivedListener(open)
    return () => sub.remove()
  }, [router])

  // Smart nudges: note each open (drops today's generic nudge). Notifications are asked for on the
  // first launch above; this asks once more from the second day if that was dismissed.
  useEffect(() => {
    const opened = () =>
      markAppOpened()
        .then(() => maybeAskNudgePermission())
        .catch(() => {})
    opened()
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') opened()
    })
    return () => sub.remove()
  }, [])

  // Notifications are always on (no switches): ask once on the first launch, then keep the Circle
  // reminders in step with the Circles.
  useEffect(() => {
    ensureNotificationPermission().catch(() => false)
  }, [])
  useEffect(() => {
    hasNotificationPermission()
      .then((ok) => (ok ? scheduleCircleReminders(circles, address, labels) : 0))
      .catch(() => {})
  }, [circles, address, labels])

  useEffect(() => {
    refreshWidget().catch(() => {})
  }, [address, circles])

  // Circle payments ("member paid"): checked automatically on open, when Teza8 comes to the front
  // and every 3 minutes while it is open (the background task covers the rest). No manual button.
  const hasCircles = circles.length > 0
  useEffect(() => {
    if (!hasCircles) return
    // New predictions in the user's Circles ride on the same checks.
    const check = () => {
      checkPaymentsAuto().catch(() => 0)
      checkNewPredictionsAuto().catch(() => 0)
    }
    const first = setTimeout(check, 2500)
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') check()
    }, 180_000)
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check()
    })
    return () => {
      clearTimeout(first)
      clearInterval(timer)
      sub.remove()
    }
  }, [hasCircles, address])

  // Money received: check balances when the wallet connects, when Teza8 comes to the front and
  // every 2 minutes while it is open (the background task covers the rest).
  useEffect(() => {
    if (!address) return
    // the connected address is persisted by WalletSync; give it a moment before the first read
    const first = setTimeout(() => checkMoneyReceived().catch(() => 0), 1500)
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') checkMoneyReceived().catch(() => 0)
    }, 120_000)
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') checkMoneyReceived().catch(() => 0)
    })
    return () => {
      clearTimeout(first)
      clearInterval(timer)
      sub.remove()
    }
  }, [address])

  return null
}
