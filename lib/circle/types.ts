export type Cadence = 'weekly' | 'biweekly'

export const CADENCE_DAYS: Record<Cadence, number> = { weekly: 7, biweekly: 14 }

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
