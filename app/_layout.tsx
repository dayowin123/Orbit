import { Stack, useRouter } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import * as Notifications from 'expo-notifications'
import 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'
import { colors } from '@/constants/theme'
import { useCircles, useLabels, useWalletAddress } from '@/services/hooks'
import { ensureNotificationPermission, scheduleCircleReminders } from '@/services/notifications'
import { registerBackgroundTask } from '@/services/background'
import { checkAlerts } from '@/services/alerts'
import { refreshWidget } from '@/widget/update'
import { useSettings } from '@/components/settings-provider'

export default function RootLayout() {
  return (
    <AppProviders>
      <Boot />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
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
  }, [address, circles, settings.network])

  return null
}
