/**
 * How often members pay: 'weekly', 'biweekly' (every 2 weeks), or a custom number of days written
 * as 'd' plus the number, e.g. 'd3' (every 3 days) or 'd30' (every 30 days). Custom periods of 7
 * and 14 days are stored as 'weekly' and 'biweekly', so older Circles and builds read them the same.
 */
export type Cadence = 'weekly' | 'biweekly' | `d${number}`

export const CADENCE_DAYS: Record<'weekly' | 'biweekly', number> = { weekly: 7, biweekly: 14 }
export const MIN_CUSTOM_DAYS = 1
export const MAX_CUSTOM_DAYS = 365

const CUSTOM_RE = /^d([1-9]\d{0,2})$/

/** Days between contributions, or null when `c` is not a valid cadence. */
export function cadenceDays(c: unknown): number | null {
  if (c === 'weekly') return 7
  if (c === 'biweekly') return 14
  if (typeof c !== 'string') return null
  const m = CUSTOM_RE.exec(c)
  if (!m) return null
  const n = Number(m[1])
  return n >= MIN_CUSTOM_DAYS && n <= MAX_CUSTOM_DAYS ? n : null
}

export function isCadence(c: unknown): c is Cadence {
  return cadenceDays(c) !== null
}

/** Cadence for "every `days` days" (7 and 14 become weekly / biweekly). Throws outside 1 to 365. */
export function cadenceFromDays(days: number): Cadence {
  if (!Number.isInteger(days) || days < MIN_CUSTOM_DAYS || days > MAX_CUSTOM_DAYS)
    throw new Error(`Pick a whole number of days from ${MIN_CUSTOM_DAYS} to ${MAX_CUSTOM_DAYS}`)
  if (days === 7) return 'weekly'
  if (days === 14) return 'biweekly'
  return `d${days}`
}

/** True for a cadence the host typed in days (not weekly or every 2 weeks). */
export const isCustomCadence = (c: unknown): boolean => isCadence(c) && c !== 'weekly' && c !== 'biweekly'

/** "Weekly", "Every 2 weeks", "Daily", "Every 3 days". */
export function cadenceLabel(c: unknown): string {
  const d = cadenceDays(c)
  if (d === 7) return 'Weekly'
  if (d === 14) return 'Every 2 weeks'
  if (d === 1) return 'Daily'
  return d ? `Every ${d} days` : 'Weekly'
}

/** Lower-case form for sentences: "weekly", "every 2 weeks", "daily", "every 3 days". */
export const cadenceWords = (c: unknown): string => {
  const l = cadenceLabel(c)
  return l.charAt(0).toLowerCase() + l.slice(1)
}

/** "a week", "every 2 weeks", "a day", "every 3 days", as in "$20 a week". */
export function cadencePer(c: unknown): string {
  const d = cadenceDays(c)
  if (d === 7) return 'a week'
  if (d === 1) return 'a day'
  return cadenceWords(c)
}

/**
 * A Circle is fully described by its invite. There is no server and no program.
 * The share is set in US dollars; each member picks which token to pay it in
 * (see lib/tokens.ts) and Teza8 converts it at the live CoinGecko price.
 */
export interface Circle {
  /** Short random id, 6-16 chars [a-z0-9]. Used in payment memos. */
  id: string
  name: string
  /** Contribution per member per round, in US dollars (whole cents), e.g. 20 = $20. */
  amountUsd: number
  cadence: Cadence
  /** ISO date (YYYY-MM-DD) of round 1. Round dates are in UTC. */
  startDate: string
  /** Ordered member wallet addresses. members[i] collects in round i + 1. */
  members: string[]
  /** Always 'mainnet'. Circles saved by older builds as 'devnet' are migrated on load. */
  network: 'mainnet'
  /**
   * Terms over time, set when the host edits a running Circle. Each segment starts at round `from`
   * (due on `date`) and applies its share and cadence to that round and every later one, until the
   * next segment. Absent: one segment from round 1 with the top-level fields. When present, the
   * top-level amountUsd/cadence are the latest terms and startDate is round 1's date.
   */
  schedule?: TermSegment[]
}

export interface TermSegment {
  /** First round (1-based) these terms apply to. */
  from: number
  amountUsd: number
  cadence: Cadence
  /** YYYY-MM-DD due date (UTC) of round `from`. */
  date: string
}

/**
 * A short-lived build had a Test (devnet) network whose Circle ids were 10 characters plus "test"
 * (14 in all). Teza8 is mainnet-only again, so those Circles are dropped wherever they show up
 * (stored on the phone, synced from the Circle server, or in an invite). Main ids are 10 characters.
 */
export function isRetiredTestCircleId(id: unknown): boolean {
  return typeof id === 'string' && id.length === 14 && id.endsWith('test')
}
