import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'
import { appUrl } from '@/lib/deeplink'
import { daysUntil, nextCircleEvent } from '@/lib/circle/rounds'
import type { PredRound } from '@/lib/predict'
import {
  CoinMove,
  correctStreak,
  generateNudge,
  isGeneric,
  NudgeCategory,
  NudgeInput,
  randomFireTime,
  sameDay,
  shouldPlan,
  canSendOn,
  trimHistory,
  dayKey,
} from '@/lib/nudges'
import { usd24hChange, usdPrice } from '@/lib/pricing'
import { CoinGeckoClient } from './coingecko'
import { loadCircles, loadNudgeStore, loadSettings, loadWalletAddress, saveNudgeStore } from './storage'

/**
 * Smart nudges: the background task calls planNudge() (it works at most every 3 h); the app calls
 * markAppOpened() when it comes to the foreground. Everything is local: CoinGecko prices through
 * the existing proxy, Circles from this phone, prediction rounds from the existing /pred/rounds
 * endpoint, and on-device copy (lib/nudges). Nudges are notifications only, never Ask messages.
 */

export const NUDGE_CHANNEL = 'nudges'
const NUDGE_PREFIX = 'nudge:'
const COINS: { id: string; symbol: string; name: string }[] = [
  { id: 'solana', symbol: 'SOL', name: 'Solana' },
  { id: 'seeker', symbol: 'SKR', name: 'Seeker' },
  { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
  { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
]

async function ensureChannel() {
  if (Platform.OS !== 'android') return
  await Notifications.setNotificationChannelAsync(NUDGE_CHANNEL, {
    name: 'Smart nudges',
    // eslint-disable-next-line import/namespace -- enum is re-exported at runtime; the resolver misses it
    importance: Notifications.AndroidImportance.DEFAULT,
  })
}

/** Cancels pending nudges; with `onlyGenericToday`, just the generic ones due today. */
export async function cancelPendingNudges(onlyGenericToday = false, now = Date.now()) {
  const store = await loadNudgeStore()
  const keep = []
  for (const h of store.history) {
    const pending = !!h.id && h.at > now
    const drop = pending && (!onlyGenericToday || (isGeneric(h.cat) && sameDay(h.at, now)))
    if (drop) await Notifications.cancelScheduledNotificationAsync(h.id!).catch(() => {})
    else keep.push(h)
  }
  if (keep.length !== store.history.length) await saveNudgeStore({ ...store, history: keep })
}

/**
 * Called when the app opens or returns to the foreground: records today's open and drops the
 * generic nudge planned for today (the user is already here). Market, Circle and streak nudges stay.
 */
export async function markAppOpened(now = Date.now()) {
  const store = await loadNudgeStore()
  const day = dayKey(now)
  const openDays = store.openDays.includes(day) ? store.openDays : [...store.openDays, day].slice(-10)
  await saveNudgeStore({ ...store, lastOpenedAt: now, openDays })
  await cancelPendingNudges(true, now)
}

/**
 * Asks for notification permission at a moment it makes sense: from the second day the app is
 * opened (never on the very first launch), once. The Settings switch asks directly.
 */
export async function maybeAskNudgePermission(): Promise<void> {
  const [settings, store] = await Promise.all([loadSettings(), loadNudgeStore()])
  if (!settings.nudges || store.permissionAsked || store.openDays.length < 2) return
  const current = await Notifications.getPermissionsAsync()
  if (current.granted || !current.canAskAgain) {
    await saveNudgeStore({ ...store, permissionAsked: true })
    return
  }
  await ensureChannel()
  await Notifications.requestPermissionsAsync().catch(() => null)
  await saveNudgeStore({ ...(await loadNudgeStore()), permissionAsked: true })
}

export async function requestNudgePermission(): Promise<boolean> {
  await ensureChannel()
  const current = await Notifications.getPermissionsAsync()
  if (current.granted) return true
  const req = await Notifications.requestPermissionsAsync()
  const store = await loadNudgeStore()
  await saveNudgeStore({ ...store, permissionAsked: true })
  return req.granted
}

async function fetchRounds(proxyUrl: string, circleId: string): Promise<PredRound[]> {
  const base = proxyUrl.replace(/\/+$/, '')
  const res = await fetch(`${base}/pred/rounds?c=${encodeURIComponent(circleId)}`, {
    headers: { accept: 'application/json' },
  })
  if (!res.ok) return []
  const body = (await res.json().catch(() => ({}))) as { rounds?: PredRound[] }
  return Array.isArray(body.rounds) ? body.rounds : []
}

/** Gathers live numbers and the user's own local state for the generator. */
async function gatherInput(now: number, lastOpenedAt: number | null): Promise<NudgeInput> {
  const [settings, circles, me] = await Promise.all([loadSettings(), loadCircles(), loadWalletAddress()])
  const cg = new CoinGeckoClient(settings.proxyUrl)
  const prices = await cg.simplePrice(COINS.map((c) => c.id)).catch(() => ({}))
  const coins: CoinMove[] = COINS.map((c) => ({
    ...c,
    price: usdPrice(prices, c.id),
    change24h: usd24hChange(prices, c.id),
  }))
  const mine = me ? circles.filter((c) => c.members.includes(me)) : []
  const ev = me ? nextCircleEvent(mine, me, new Date(now)) : null
  const nextEvent =
    ev && (ev.kind === 'collect' || ev.amountUsd > 0)
      ? {
          circleId: ev.circleId,
          circleName: ev.circleName,
          kind: ev.kind,
          days: daysUntil(ev.date),
          amountUsd: ev.amountUsd,
        }
      : null
  let openRound: NudgeInput['openRound'] = null
  let streak: NudgeInput['streak'] = null
  if (me) {
    for (const c of mine.slice(0, 4)) {
      const rounds = await fetchRounds(settings.proxyUrl, c.id).catch(() => [])
      const open = rounds.find((r) => r.status === 'open' && r.lock * 1000 > now)
      if (open && !openRound) openRound = { circleId: c.id, circleName: c.name, asset: open.asset }
      const n = correctStreak(rounds, me)
      if (n >= 2 && (!streak || n > streak.count)) streak = { count: n, circleId: c.id }
    }
  }
  return {
    now,
    coins,
    circles: mine.map((c) => ({ id: c.id, name: c.name })),
    nextEvent,
    openRound,
    streak,
    lastOpenedAt,
  }
}

/**
 * Plans the next nudge (called by the background task). Runs at most every 3 h, schedules at
 * most one pending nudge at a time, at a random allowed time, within the 2-a-day cap. Does
 * nothing when the switch is off or notifications are not allowed (it never asks from here).
 */
export async function planNudge(now = Date.now(), rand: () => number = Math.random): Promise<NudgeCategory | null> {
  const settings = await loadSettings()
  if (!settings.nudges) {
    await cancelPendingNudges(false, now)
    return null
  }
  const store = await loadNudgeStore()
  if (!shouldPlan(now, store.lastPlannedAt)) return null
  if (store.history.some((h) => h.id && h.at > now)) return null
  const perm = await Notifications.getPermissionsAsync()
  if (!perm.granted) return null
  const fireAt = randomFireTime(now, rand)
  await saveNudgeStore({ ...store, lastPlannedAt: now })
  if (!canSendOn(store.history, fireAt)) return null
  const input = await gatherInput(now, store.lastOpenedAt)
  const nudge = generateNudge(input, store.history, fireAt, rand)
  if (!nudge) return null
  await ensureChannel()
  const id = `${NUDGE_PREFIX}${nudge.cat}:${fireAt}`
  await Notifications.scheduleNotificationAsync({
    identifier: id,
    content: { title: nudge.title, body: nudge.body, data: { url: appUrl(nudge.path), nudge: nudge.cat } },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: new Date(fireAt),
      channelId: NUDGE_CHANNEL,
    },
  })
  const latest = await loadNudgeStore()
  await saveNudgeStore({
    ...latest,
    lastPlannedAt: now,
    history: trimHistory([...latest.history, { at: fireAt, cat: nudge.cat, tpl: nudge.tpl, key: nudge.key, id }]),
  })
  return nudge.cat
}
