import AsyncStorage from '@react-native-async-storage/async-storage'
import { Circle } from '@/lib/circle/types'
import { DEFAULT_PROXY_URL } from '@/lib/config'
import { migrateCircles, migrateSettings, Settings } from '@/lib/settings'
import type { WidgetCoinRow } from '@/lib/widget-layout'
import { ChatMessage, HISTORY_KEPT } from '@/lib/ai'
import { MAX_ALERTS, PriceAlert } from '@/lib/alerts'
import type { SentNudge } from '@/lib/nudges'
import { addTombstone, removeTombstone, withoutDeleted } from '@/lib/circle/sync'
import type { BalanceSnapshot } from '@/lib/balances'
import { addPaidMark, PaidMark, pruneMarks } from '@/lib/circle/paid-marks'

/** Only public data is stored: settings, Circles, public keys and labels. Never keys or seeds. */
const K = {
  settings: 'orbit.settings.v1',
  // v2: Circles are set in US dollars (v1 stored a USDC amount + mint)
  circles: 'orbit.circles.v2',
  labels: 'orbit.labels.v1',
  wallet: 'orbit.wallet.v1',
  seen: 'orbit.seenPayments.v1',
  snapshot: 'orbit.widgetSnapshot.v2',
  chat: 'orbit.chat.v1',
  alerts: 'orbit.alerts.v1',
  nudges: 'teza8.nudges.v1',
  deleted: 'teza8.deletedCircles.v1',
  balances: 'teza8.lastBalances.v1',
  paidMarks: 'teza8.paidMarks.v1',
}

export type { Settings }

export const DEFAULT_SETTINGS: Settings = {
  proxyUrl: DEFAULT_PROXY_URL,
  voiceReplies: true,
  name: '',
  avatarId: null,
  namePrompted: false,
}

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
const writeJson = (key: string, value: unknown) => AsyncStorage.setItem(key, JSON.stringify(value))

/** Older builds stored `network` and `widgetCoin` keys; migrateSettings drops them (Teza8 is mainnet-only). */
export const loadSettings = async (): Promise<Settings> =>
  migrateSettings(await readJson<unknown>(K.settings, {}), DEFAULT_SETTINGS)
export const saveSettings = (s: Settings) => writeJson(K.settings, s)

/** Circles deleted on this phone; they never come back from sync (see lib/circle/sync tombstones). */
export const loadDeletedCircles = async (): Promise<string[]> => {
  const v = await readJson<unknown>(K.deleted, [])
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}
export async function markCircleDeleted(id: string) {
  await writeJson(K.deleted, addTombstone(await loadDeletedCircles(), id))
}
/** Replaces the whole tombstone list (used to add the server's list after a reinstall). */
export const saveDeletedCircles = (ids: string[]) => writeJson(K.deleted, ids)
/** Only when the user joins the Circle again on purpose (Join / Open on an invite). */
export async function clearCircleDeleted(id: string) {
  const list = await loadDeletedCircles()
  if (list.includes(id)) await writeJson(K.deleted, removeTombstone(list, id))
}

export const loadCircles = async (): Promise<Circle[]> =>
  withoutDeleted(migrateCircles(await readJson<unknown>(K.circles, [])), await loadDeletedCircles())
export const saveCircles = (c: Circle[]) => writeJson(K.circles, c)
export async function upsertCircle(circle: Circle): Promise<Circle[]> {
  const all = await loadCircles()
  const next = [...all.filter((c) => c.id !== circle.id), circle]
  await saveCircles(next)
  return next
}
/** Deletes a Circle from this phone for good (a tombstone keeps sync from re-adding it). */
export async function removeCircle(id: string): Promise<Circle[]> {
  await markCircleDeleted(id)
  const next = (await loadCircles()).filter((c) => c.id !== id)
  await saveCircles(next)
  return next
}

/** address -> display name (from device contacts or typed by the user) */
export const loadLabels = () => readJson<Record<string, string>>(K.labels, {})
export async function setLabel(address: string, name: string) {
  const labels = await loadLabels()
  if (name.trim()) labels[address] = name.trim()
  else delete labels[address]
  await writeJson(K.labels, labels)
  return labels
}

/** Last connected wallet public key, so the widget and background task know whose data to show. */
export const loadWalletAddress = () => readJson<string | null>(K.wallet, null)
export const saveWalletAddress = (address: string | null) => writeJson(K.wallet, address)

export const loadSeenPayments = () => readJson<string[]>(K.seen, [])
export const saveSeenPayments = (sigs: string[]) => writeJson(K.seen, sigs.slice(-500))

export interface WidgetSnapshot {
  updatedAt: number
  walletValue: string | null
  /** SKR price and 24h change (kept for snapshots written by older builds; `coins` has every coin). */
  skrPrice: string | null
  skrChange: number | null
  nextEvent: string | null
  /** e.g. "Family pot $40.00 of $60.00 · now $40.62" */
  potValue: string | null
  genesis: boolean
  /** e.g. "+$1.20 (+0.80%) 24h" from CoinGecko 24h changes of the wallet's holdings. */
  walletChange?: string | null
  walletUp?: boolean | null
  /** SKR 7-day USD prices from CoinGecko, downsampled for the medium widget's mini chart. */
  skrChart?: number[] | null
  /** Every widget coin (SKR, SOL, BTC, ETH, JUP) with price and 24h change, from one /coins/markets call. */
  coins?: WidgetCoinRow[]
  /** Which coin the small widget shows (index into SMALL_ROTATION); moves on by one each update. */
  rotation?: number
  /** Large layout tiles the user switched on (Settings > Home screen). Missing = on. */
  showBalance?: boolean
  showCircle?: boolean
  /** Circle tile: name, "$40 of $60 collected", progress 0..1. */
  circleName?: string | null
  circleLine?: string | null
  circleProgress?: number | null
}
export const loadSnapshot = () => readJson<WidgetSnapshot | null>(K.snapshot, null)
export const saveSnapshot = (s: WidgetSnapshot) => writeJson(K.snapshot, s)

/** Assistant conversation (its memory across sessions). Stays on this phone; cleared from the Voice tab. */
export const loadChat = () => readJson<ChatMessage[]>(K.chat, [])
export const saveChat = (messages: ChatMessage[]) => writeJson(K.chat, messages.slice(-HISTORY_KEPT))
export const clearChat = () => AsyncStorage.removeItem(K.chat)

/** Price alerts (any CoinGecko coin or Solana token). Stored on this phone only. */
export const loadAlerts = () => readJson<PriceAlert[]>(K.alerts, [])
export const saveAlerts = (alerts: PriceAlert[]) => writeJson(K.alerts, alerts.slice(-MAX_ALERTS))

/** Smart nudges bookkeeping (kept apart from the Ask chat; nudges never appear there). */
export interface NudgeStore {
  history: SentNudge[]
  lastPlannedAt: number | null
  lastOpenedAt: number | null
  /** distinct local days the app was opened (capped), to ask for notifications on the 2nd day */
  openDays: string[]
  permissionAsked: boolean
}
const EMPTY_NUDGES: NudgeStore = {
  history: [],
  lastPlannedAt: null,
  lastOpenedAt: null,
  openDays: [],
  permissionAsked: false,
}
export const loadNudgeStore = async (): Promise<NudgeStore> => ({
  ...EMPTY_NUDGES,
  ...(await readJson<Partial<NudgeStore>>(K.nudges, {})),
})
export const saveNudgeStore = (s: NudgeStore) => writeJson(K.nudges, s)

/** Last seen wallet balances, for "Money received" alerts. */
export const loadBalanceSnapshot = () => readJson<BalanceSnapshot | null>(K.balances, null)
export const saveBalanceSnapshot = (s: BalanceSnapshot) => writeJson(K.balances, s)

/** Circle rounds this phone just paid (see lib/circle/paid-marks): Home hides their Pay now row. */
export const loadPaidMarks = async (): Promise<PaidMark[]> => {
  const v = await readJson<unknown>(K.paidMarks, [])
  return Array.isArray(v) ? pruneMarks(v as PaidMark[]) : []
}
export async function savePaidMark(mark: PaidMark): Promise<PaidMark[]> {
  const next = addPaidMark(await loadPaidMarks(), mark)
  await writeJson(K.paidMarks, next)
  return next
}
export const markRoundPaid = (circleId: string, round: number, payer: string, signature: string) =>
  savePaidMark({ circleId, round, payer, signature, at: Date.now() })
