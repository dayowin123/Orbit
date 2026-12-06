export type Cadence = 'weekly' | 'biweekly'

export const CADENCE_DAYS: Record<Cadence, number> = { weekly: 7, biweekly: 14 }

/**
 * A Circle is fully described by its invite. There is no server and no program.
 * The share is set in US dollars; each member picks which token to pay it in
 * (see lib/tokens.ts) and Orbit converts it at the live CoinGecko price.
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
}
