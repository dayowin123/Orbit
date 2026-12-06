/**
 * Settings shape and the pure migrations applied when stored data is loaded. Unit-tested.
 * Orbit is mainnet-only: settings saved by older builds may carry `network: 'devnet'`, and
 * Circles may carry `network: 'devnet'`. Both are moved to mainnet on load; nothing else changes.
 */
import type { Circle } from './circle/types'
import { AVATAR_COUNT } from './avatars'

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
  }
}

/** Every stored Circle runs on mainnet now. */
export function migrateCircles(stored: unknown): Circle[] {
  if (!Array.isArray(stored)) return []
  return stored
    .filter((c) => c && typeof c === 'object' && typeof (c as Circle).id === 'string')
    .map((c) => ({ ...(c as Circle), network: 'mainnet' as const }))
}

/** Storage keys of older builds that must not leak into the mainnet-only app. */
export const LEGACY_WALLET_KEYS = ['orbit.mwa.auth.devnet.v1', 'orbit.mwa.auth.mainnet.v1', 'authorization-cache']
