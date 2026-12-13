import AsyncStorage from '@react-native-async-storage/async-storage'
import { appUrl } from '@/lib/deeplink'
import { newPredictionAlerts, rememberSeen } from '@/lib/predict'
import { shouldRunCheck } from '@/lib/throttle'
import { notifyNow } from './notifications'
import { fetchOpenRounds } from './predict'
import { loadCircles, loadSettings, loadWalletAddress } from './storage'

const SEEN_KEY = 'teza8.seenPredRounds.v1'

async function loadSeen(): Promise<string[]> {
  try {
    const v = JSON.parse((await AsyncStorage.getItem(SEEN_KEY)) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/**
 * New prediction alerts: finds open rounds in the user's Circles that this phone has not announced
 * and fires "New prediction in Family: BTC in 5 min. Join before 2:35 PM", opening the round.
 * Runs on open, on return to the front, every 3 minutes while open, on the Circles tab and in the
 * background task. Returns how many alerts it showed.
 */
export async function checkNewPredictions(): Promise<number> {
  const [circles, me, settings] = await Promise.all([loadCircles(), loadWalletAddress(), loadSettings()])
  const mine = circles.filter((c) => !me || c.members.includes(me))
  if (!mine.length) return 0
  const base = settings.proxyUrl.replace(/\/+$/, '')
  const open = await fetchOpenRounds(
    base,
    mine.map((c) => c.id),
  )
  const seen = await loadSeen()
  const names = new Map(mine.map((c) => [c.id, c.name]))
  const alerts = newPredictionAlerts(open, seen, me, (id) => names.get(id) ?? null, Math.floor(Date.now() / 1000))
  await AsyncStorage.setItem(SEEN_KEY, JSON.stringify(rememberSeen(seen, open)))
  for (const a of alerts) await notifyNow(a.title, a.body, appUrl(a.path)).catch(() => {})
  return alerts.length
}

/** In-app runs share one call and skip if one ran in the last 45 s (unless forced). */
let last: number | null = null
let running: Promise<number> | null = null
export function checkNewPredictionsAuto(force = false): Promise<number> {
  if (running) return running
  const now = Date.now()
  if (!shouldRunCheck(last, now, 45_000, force)) return Promise.resolve(0)
  last = now
  running = checkNewPredictions()
    .catch(() => 0)
    .finally(() => {
      running = null
    })
  return running
}
