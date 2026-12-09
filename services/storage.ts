import AsyncStorage from '@react-native-async-storage/async-storage'
import { Circle } from '@/lib/circle/types'
import { DEFAULT_NETWORK, DEFAULT_PROXY_URL, setActiveNetwork } from '@/lib/config'
import { DEFAULT_WIDGET_COIN, migrateCircles, migrateSettings, Settings } from '@/lib/settings'
import { ChatMessage, HISTORY_KEPT } from '@/lib/ai'
import { MAX_ALERTS, PriceAlert } from '@/lib/alerts'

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
}

export type { Settings }

export const DEFAULT_SETTINGS: Settings = {
  proxyUrl: DEFAULT_PROXY_URL,
  notifications: true,
  voiceReplies: true,
  name: '',
  avatarId: null,
  namePrompted: false,
  network: DEFAULT_NETWORK,
  widgetCoin: DEFAULT_WIDGET_COIN,
  widgetShowBalance: true,
  widgetShowCircle: true,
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

/** The mainnet-only build dropped `network` on save, so its settings load as Main. */
export const loadSettings = async (): Promise<Settings> =>
  migrateSettings(await readJson<unknown>(K.settings, {}), DEFAULT_SETTINGS)

/**
 * For headless entry points (widget, background task) that may run without the app open: loads
 * settings and points RPC reads and the token list at the saved network. Inside the app the
 * settings provider owns the active network instead.
 */
export async function loadSettingsHeadless(): Promise<Settings> {
  const s = await loadSettings()
  setActiveNetwork(s.network)
  return s
}
export const saveSettings = (s: Settings) => writeJson(K.settings, s)

export const loadCircles = async (): Promise<Circle[]> => migrateCircles(await readJson<unknown>(K.circles, []))
export const saveCircles = (c: Circle[]) => writeJson(K.circles, c)
export async function upsertCircle(circle: Circle): Promise<Circle[]> {
  const all = await loadCircles()
  const next = [...all.filter((c) => c.id !== circle.id), circle]
  await saveCircles(next)
  return next
}
export async function removeCircle(id: string): Promise<Circle[]> {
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
  /** Price of the widget's coin (named skr* because SKR was the only coin before it was customizable). */
  skrPrice: string | null
  skrChange: number | null
  nextEvent: string | null
  /** e.g. "Family pot $40.00 of $60.00 · now $40.62" */
  potValue: string | null
  genesis: boolean
  /** e.g. "+$1.20 (+0.80%) 24h" from CoinGecko 24h changes of the wallet's holdings. */
  walletChange?: string | null
  walletUp?: boolean | null
  /** The coin's 7-day USD prices from CoinGecko, downsampled for the widget chart. */
  skrChart?: number[] | null
  /** Which coin the price is for (Settings > Home screen). Missing = SKR. */
  coinId?: string
  coinSymbol?: string
  coinName?: string
  /** Large layout tiles the user switched on (Settings > Home screen). Missing = on. */
  showBalance?: boolean
  showCircle?: boolean
  /** 'devnet' when Orbit is on the Test network (the widget says so). */
  network?: 'mainnet' | 'devnet'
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
