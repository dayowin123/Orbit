import { generateCircleId, validateCircle } from '@/lib/circle/invite'
import { Cadence, Circle } from '@/lib/circle/types'
import { publishCircle } from './circle-sync'
import { upsertCircle } from './storage'

/** Tomorrow (UTC), the default first round of a new Circle. */
export function tomorrowIso(now = Date.now()): string {
  return new Date(now + 86_400_000).toISOString().slice(0, 10)
}

/**
 * Creates a Circle with the user as its first member (Ask's "create a Circle" after the user taps
 * Confirm), saves it and shares it so people who scan the invite show up. Same rules as New Circle.
 */
export async function createCircleQuick(a: {
  name: string
  amountUsd: number
  cadence: Cadence
  me: string
  profile: { name: string; avatar: number | null }
}): Promise<Circle> {
  const circle: Circle = {
    id: generateCircleId(),
    name: a.name.trim(),
    amountUsd: Math.round(a.amountUsd * 100) / 100,
    cadence: a.cadence,
    startDate: tomorrowIso(),
    members: [a.me],
    network: 'mainnet',
  }
  const errors = validateCircle(circle)
  if (errors.length) throw new Error(errors.join('\n'))
  await upsertCircle(circle)
  await publishCircle(circle, { host: a.me, profile: a.profile }).catch(() => null)
  return circle
}
