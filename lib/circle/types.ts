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
  /**
   * 'mainnet' (Main) or 'devnet' (Test). The shared Circle server only knows mainnet, so a Test
   * Circle is also marked in its id (TEST_ID_SUFFIX) and the network survives a sync round trip.
   */
  network: CircleNetwork
}

export type CircleNetwork = 'mainnet' | 'devnet'

/**
 * Test Circles get ids of 10 random characters plus this suffix (14 characters). Main ids are
 * always 10 characters, so the two can never be confused.
 */
export const TEST_ID_SUFFIX = 'test'

export function isTestCircleId(id: string): boolean {
  return typeof id === 'string' && id.length === 14 && id.endsWith(TEST_ID_SUFFIX)
}

/** The network a Circle belongs to, read from its id (the only marker that survives sync). */
export function circleNetwork(c: Pick<Circle, 'id'>): CircleNetwork {
  return isTestCircleId(c.id) ? 'devnet' : 'mainnet'
}

/** The Circles that belong to a network (each Circle only shows and acts on its own network). */
export function circlesOn<T extends Pick<Circle, 'network'>>(circles: T[], network: CircleNetwork): T[] {
  return circles.filter((c) => c.network === network)
}
