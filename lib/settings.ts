/**
 * Settings shape and the pure migrations applied when stored data is loaded. Unit-tested.
 * Teza8 is mainnet-only: settings saved by older builds may carry `network: 'devnet'` (or a
 * `widgetCoin` from the build that had a coin picker, or `liveCharts` from the build where live
 * Home charts were optional); these are dropped on load. Circles saved as
 * 'devnet' move to mainnet, and Circles of the retired Test network (ids ending in "test") are dropped.
 */
import type { Circle } from './circle/types'
import { isRetiredTestCircleId } from './circle/types'
import { AVATAR_COUNT } from './avatars'

/** All values are shown in US dollars by default; the converter supports other currencies. */
export interface Settings {
  proxyUrl: string
  notifications: boolean
  /** Read assistant replies aloud with the natural voice from the proxy (Workers AI). */
  voiceReplies: boolean
  /** What Teza8 calls the user ("Good evening, bromo981"). Empty = no name. */
  name: string
  /** Chosen avatar (0..29), or null to use the one derived from the wallet address. */
  avatarId: number | null
  /** The one-time "What should we call you?" prompt was answered or skipped. */
  namePrompted: boolean
  /** Home-screen widget: show the wallet balance tile on the large layout. */
  widgetShowBalance: boolean
  /** Home-screen widget: show the Circle tile on the large layout. */
  widgetShowCircle: boolean
  /** Smart nudges: up to two friendly local notifications a day (market moves, Circles, predictions). */
  nudges: boolean
  /** "Money received" alerts when the wallet's SOL or token balance goes up (any sender). */
  moneyAlerts: boolean
}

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
    widgetShowBalance: typeof s.widgetShowBalance === 'boolean' ? s.widgetShowBalance : defaults.widgetShowBalance,
    widgetShowCircle: typeof s.widgetShowCircle === 'boolean' ? s.widgetShowCircle : defaults.widgetShowCircle,
    nudges: typeof s.nudges === 'boolean' ? s.nudges : defaults.nudges,
    moneyAlerts: typeof s.moneyAlerts === 'boolean' ? s.moneyAlerts : defaults.moneyAlerts,
  }
}

/** Every stored Circle runs on mainnet; Test network Circles of the retired devnet build are dropped. */
export function migrateCircles(stored: unknown): Circle[] {
  if (!Array.isArray(stored)) return []
  return stored
    .filter((c) => c && typeof c === 'object' && typeof (c as Circle).id === 'string')
    .filter((c) => !isRetiredTestCircleId((c as Circle).id))
    .map((c) => ({ ...(c as Circle), network: 'mainnet' as const }))
}

/**
 * Wallet authorization keys of older builds, deleted on start. The current mainnet key
 * (orbit.mwa.auth.mainnet.v2) is not here, so a saved mainnet connection keeps working.
 */
export const LEGACY_WALLET_KEYS = [
  'orbit.mwa.auth.devnet.v1',
  'orbit.mwa.auth.mainnet.v1',
  'authorization-cache',
  'orbit.mwa.auth.devnet.v2',
]
