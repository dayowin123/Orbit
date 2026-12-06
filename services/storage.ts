import AsyncStorage from '@react-native-async-storage/async-storage'
import { Circle } from '@/lib/circle/types'
import { DEFAULT_NETWORK, DEFAULT_PROXY_URL, NetworkId } from '@/lib/config'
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

/** All values are shown in US dollars, so there is no currency setting. */
export interface Settings {
  network: NetworkId
  proxyUrl: string
  notifications: boolean
  /** Read assistant replies aloud with the natural voice from the proxy (Workers AI). */
  voiceReplies: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  network: DEFAULT_NETWORK,
  proxyUrl: DEFAULT_PROXY_URL,
  notifications: true,
  voiceReplies: true,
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

export const loadSettings = async (): Promise<Settings> => {
  const stored = await readJson<Partial<Settings> & Record<string, unknown>>(K.settings, {})
  return {
    network: stored.network === 'mainnet' || stored.network === 'devnet' ? stored.network : DEFAULT_SETTINGS.network,
    proxyUrl: typeof stored.proxyUrl === 'string' && stored.proxyUrl ? stored.proxyUrl : DEFAULT_SETTINGS.proxyUrl,
    notifications: typeof stored.notifications === 'boolean' ? stored.notifications : DEFAULT_SETTINGS.notifications,
    voiceReplies: typeof stored.voiceReplies === 'boolean' ? stored.voiceReplies : DEFAULT_SETTINGS.voiceReplies,
  }
}
export const saveSettings = (s: Settings) => writeJson(K.settings, s)

export const loadCircles = () => readJson<Circle[]>(K.circles, [])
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
  skrPrice: string | null
  skrChange: number | null
  nextEvent: string | null
  /** e.g. "Family pot $40.00 of $60.00 · now $40.62" */
  potValue: string | null
  genesis: boolean
  /** e.g. "▲ $1.20 (0.8%) 24h" from CoinGecko 24h changes of the wallet's holdings. */
  walletChange?: string | null
  walletUp?: boolean | null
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
