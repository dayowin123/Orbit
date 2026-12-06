import { Stack, useRouter } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import * as Notifications from 'expo-notifications'
import 'react-native-reanimated'
import { useFonts } from 'expo-font'
import { AppProviders } from '@/components/app-providers'
import { colors, fonts } from '@/constants/theme'
import { useCircles, useLabels, useWalletAddress } from '@/services/hooks'
import { ensureNotificationPermission, scheduleCircleReminders } from '@/services/notifications'
import { registerBackgroundTask } from '@/services/background'
import { checkAlerts } from '@/services/alerts'
import { refreshWidget } from '@/widget/update'
import { useSettings } from '@/components/settings-provider'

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
        <Stack.Screen name="circle/[id]" options={{ title: 'Circle' }} />
        <Stack.Screen name="join" options={{ title: 'Join a Circle' }} />
        <Stack.Screen name="confirm" options={{ title: 'Confirm payment', presentation: 'modal' }} />
        <Stack.Screen name="scan" options={{ title: 'Scan QR' }} />
        <Stack.Screen name="prices" options={{ title: 'Prices' }} />
        <Stack.Screen name="coin/[id]" options={{ title: 'Coin' }} />
        <Stack.Screen name="token/[address]" options={{ title: 'Token check' }} />
        <Stack.Screen name="convert" options={{ title: 'Convert' }} />
        <Stack.Screen name="profile" options={{ title: 'Profile' }} />
      </Stack>
      <StatusBar style="light" />
    </AppProviders>
  )
}

/** Side effects: permissions, reminders, background task, widget refresh, notification taps. */
function Boot() {
  const router = useRouter()
  const address = useWalletAddress()
  const { circles } = useCircles()
  const { labels } = useLabels()
  const { settings } = useSettings()

  useEffect(() => {
    registerBackgroundTask().catch(() => {})
    // Price alerts are also checked every time Orbit opens (the background task covers the rest).
    checkAlerts().catch(() => {})
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      const url = r.notification.request.content.data?.url
      if (typeof url !== 'string') return
      const tail = url.split('/').pop() ?? ''
      if (url.startsWith('orbit://circle/')) router.push(`/circle/${tail}`)
      else if (url.startsWith('orbit://coin/')) router.push(`/coin/${tail}`)
      else if (url.startsWith('orbit://token/')) router.push(`/token/${tail}`)
    })
    return () => sub.remove()
  }, [router])

  useEffect(() => {
    if (!settings.notifications) {
      scheduleCircleReminders([], null).catch(() => {})
      return
    }
    ensureNotificationPermission()
      .then((ok) => (ok ? scheduleCircleReminders(circles, address, labels) : 0))
      .catch(() => {})
  }, [circles, address, labels, settings.notifications])

  useEffect(() => {
    refreshWidget().catch(() => {})
  }, [address, circles])

  return null
}
