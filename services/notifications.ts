import * as Notifications from 'expo-notifications'
import { appUrl } from '@/lib/deeplink'
import { Platform } from 'react-native'
import { Circle } from '@/lib/circle/types'
import { plannedReminders } from '@/lib/circle/reminders'

/** Local notifications only: no Firebase, no push server. */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
})

/** True when notifications are allowed (never shows the system prompt). */
export async function hasNotificationPermission(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('circles', {
      name: 'Circle reminders',
      // eslint-disable-next-line import/namespace -- enum is re-exported at runtime; the resolver misses it
      importance: Notifications.AndroidImportance.DEFAULT,
    })
  }
  const current = await Notifications.getPermissionsAsync()
  if (current.granted) return true
  const req = await Notifications.requestPermissionsAsync()
  return req.granted
}

export async function scheduleCircleReminders(
  circles: Circle[],
  me: string | null,
  labels: Record<string, string> = {},
) {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync()
  for (const n of scheduled) {
    if (String(n.identifier).startsWith('orbit:')) await Notifications.cancelScheduledNotificationAsync(n.identifier)
  }
  if (!me) return 0
  let count = 0
  for (const c of circles) {
    for (const r of plannedReminders(c, me, new Date(), (a) => labels[a] ?? short(a)).slice(0, 10)) {
      await Notifications.scheduleNotificationAsync({
        identifier: `orbit:${r.id}`,
        content: { title: r.title, body: r.body, data: { url: appUrl(`circle/${c.id}`) } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.date, channelId: 'circles' },
      })
      count++
    }
  }
  return count
}

export async function notifyNow(title: string, body: string, url?: string) {
  await Notifications.scheduleNotificationAsync({ content: { title, body, data: url ? { url } : {} }, trigger: null })
}

function short(a: string) {
  return `${a.slice(0, 4)}…${a.slice(-4)}`
}
