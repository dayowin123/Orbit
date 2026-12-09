/**
 * Settings shape and the pure migrations applied when stored data is loaded. Unit-tested.
 * The network is a user setting (Main by default, Test = devnet). A stored value that is not a
 * known network falls back to Main. Circles keep their own network tag (see migrateCircles).
 */
import type { Circle } from './circle/types'
import { circleNetwork } from './circle/types'
import { AVATAR_COUNT } from './avatars'
import { DEFAULT_NETWORK, isNetworkId, NetworkId } from './config'

/** All values are shown in US dollars by default; the converter supports other currencies. */
export interface Settings {
  proxyUrl: string
  notifications: boolean
  /** Read assistant replies aloud with the natural voice from the proxy (Workers AI). */
  voiceReplies: boolean
  /** What Orbit calls the user ("Good evening, bromo981"). Empty = no name. */
  name: string
  /** Chosen avatar (0..29), or null to use the one derived from the wallet address. */
  avatarId: number | null
  /** The one-time "What should we call you?" prompt was answered or skipped. */
  namePrompted: boolean
  /** Solana cluster: 'mainnet' (Main, real money) or 'devnet' (Test, free test SOL). */
  network: NetworkId
  /** Home-screen widget: which coin it shows (CoinGecko id, one of WIDGET_COINS). */
  widgetCoin: string
  /** Home-screen widget: show the wallet balance tile on the large layout. */
  widgetShowBalance: boolean
  /** Home-screen widget: show the Circle tile on the large layout. */
  widgetShowCircle: boolean
}

/** Coins the widget can show. SKR is the default (Seeker owners). */
export const WIDGET_COINS = [
  { id: 'seeker', symbol: 'SKR', name: 'Seeker' },
  { id: 'solana', symbol: 'SOL', name: 'Solana' },
  { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
  { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
  { id: 'usd-coin', symbol: 'USDC', name: 'USD Coin' },
  { id: 'jupiter-exchange-solana', symbol: 'JUP', name: 'Jupiter' },
  { id: 'bonk', symbol: 'BONK', name: 'Bonk' },
] as const
export const DEFAULT_WIDGET_COIN = 'seeker'
export const widgetCoinOf = (id: unknown) => WIDGET_COINS.find((c) => c.id === id) ?? WIDGET_COINS[0]

export const MAX_NAME_LENGTH = 24

/** Trims, drops a leading @ and caps the length. */
export function cleanName(input: unknown): string {
  if (typeof input !== 'string') return ''
  return input
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .replace(/^@+/, '')
    .trim()
    .slice(0, MAX_NAME_LENGTH)
}

export function migrateSettings(stored: unknown, defaults: Settings): Settings {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>
  const avatar = s.avatarId
  return {
    proxyUrl: typeof s.proxyUrl === 'string' && s.proxyUrl ? s.proxyUrl : defaults.proxyUrl,
    notifications: typeof s.notifications === 'boolean' ? s.notifications : defaults.notifications,
    voiceReplies: typeof s.voiceReplies === 'boolean' ? s.voiceReplies : defaults.voiceReplies,
    name: cleanName(s.name),
    avatarId:
      typeof avatar === 'number' && Number.isInteger(avatar) && avatar >= 0 && avatar < AVATAR_COUNT ? avatar : null,
    namePrompted: typeof s.namePrompted === 'boolean' ? s.namePrompted : defaults.namePrompted,
    network: isNetworkId(s.network) ? s.network : (defaults.network ?? DEFAULT_NETWORK),
    widgetCoin: WIDGET_COINS.some((c) => c.id === s.widgetCoin) ? (s.widgetCoin as string) : defaults.widgetCoin,
    widgetShowBalance: typeof s.widgetShowBalance === 'boolean' ? s.widgetShowBalance : defaults.widgetShowBalance,
    widgetShowCircle: typeof s.widgetShowCircle === 'boolean' ? s.widgetShowCircle : defaults.widgetShowCircle,
  }
}

/**
 * Loads stored Circles and settles each one's network. A Circle is on Test only when it was made
 * on Test (its id carries the test marker, see circleNetwork). Circles saved by older builds,
 * including ones once tagged 'devnet', stay on Main exactly as the mainnet-only build showed them.
 */
export function migrateCircles(stored: unknown): Circle[] {
  if (!Array.isArray(stored)) return []
  return stored
    .filter((c) => c && typeof c === 'object' && typeof (c as Circle).id === 'string')
    .map((c) => ({ ...(c as Circle), network: circleNetwork(c as Circle) }))
}

/** Storage keys of older builds (before per-network auth caches) that are deleted on start. */
export const LEGACY_WALLET_KEYS = ['orbit.mwa.auth.devnet.v1', 'orbit.mwa.auth.mainnet.v1', 'authorization-cache']
