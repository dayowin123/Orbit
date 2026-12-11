import { CADENCE_DAYS, Circle } from './types'
import { formatUsd } from '../pricing'

const DAY_MS = 86_400_000

export function parseStartDate(startDate: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDate)
  if (!m) throw new Error(`Invalid start date: ${startDate}`)
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  if (Number.isNaN(t)) throw new Error(`Invalid start date: ${startDate}`)
  return t
}

export function totalRounds(circle: Pick<Circle, 'members'>): number {
  return circle.members.length
}

/** UTC midnight timestamp when round `round` (1-based) is due. */
export function roundDueDate(circle: Pick<Circle, 'startDate' | 'cadence'>, round: number): Date {
  if (!Number.isInteger(round) || round < 1) throw new Error('Round must be a positive integer')
  return new Date(parseStartDate(circle.startDate) + (round - 1) * CADENCE_DAYS[circle.cadence] * DAY_MS)
}

export function recipientForRound(circle: Pick<Circle, 'members'>, round: number): string {
  const r = circle.members[round - 1]
  if (!r) throw new Error(`Round ${round} is out of range`)
  return r
}

/** Dollar value each round's collector receives: everyone except the collector pays one share. */
export function potUsd(circle: Pick<Circle, 'amountUsd' | 'members'>): number {
  return round6(circle.amountUsd * Math.max(0, circle.members.length - 1))
}

export type CircleStage = 'not_started' | 'active' | 'completed'

export interface RoundInfo {
  stage: CircleStage
  /** The round currently collecting (1-based). Before start: 1. After the end: totalRounds. */
  round: number
  recipient: string
  dueDate: Date
  /** Next round number, or null on the last round. */
  nextRound: number | null
  nextDueDate: Date | null
  nextRecipient: string | null
}

/**
 * The current round is the latest round whose due date is on or before `now`.
 * Round r is "open" from its due date until the next round's due date.
 */
export function currentRound(circle: Circle, now: Date = new Date()): RoundInfo {
  const n = totalRounds(circle)
  if (n < 1) throw new Error('A Circle needs at least 1 member')
  const start = parseStartDate(circle.startDate)
  const period = CADENCE_DAYS[circle.cadence] * DAY_MS
  const elapsed = now.getTime() - start
  let stage: CircleStage
  let round: number
  if (elapsed < 0) {
    stage = 'not_started'
    round = 1
  } else {
    round = Math.floor(elapsed / period) + 1
    if (round > n) {
      stage = 'completed'
      round = n
    } else {
      stage = 'active'
    }
  }
  const nextRound = stage === 'active' && round < n ? round + 1 : null
  return {
    stage,
    round,
    recipient: recipientForRound(circle, round),
    dueDate: roundDueDate(circle, round),
    nextRound,
    nextDueDate: nextRound ? roundDueDate(circle, nextRound) : null,
    nextRecipient: nextRound ? recipientForRound(circle, nextRound) : null,
  }
}

/** The 1-based round in which `member` collects, or null if not a member. */
export function payoutRoundFor(circle: Pick<Circle, 'members'>, member: string): number | null {
  const i = circle.members.indexOf(member)
  return i === -1 ? null : i + 1
}

/** Members who owe a contribution in `round` (everyone but the collector). */
export function payersForRound(circle: Pick<Circle, 'members'>, round: number): string[] {
  const recipient = recipientForRound(circle, round)
  return circle.members.filter((m) => m !== recipient)
}

/** Convert whole-unit amount to base units (bigint) without float drift. */
export function toBaseUnits(amount: number, decimals: number): bigint {
  if (!Number.isFinite(amount) || amount < 0) throw new Error('Invalid amount')
  const [whole, frac = ''] = amount.toFixed(decimals).split('.')
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals) || '0')
}

export function fromBaseUnits(raw: bigint | string, decimals: number): number {
  const v = typeof raw === 'string' ? BigInt(raw) : raw
  const d = 10n ** BigInt(decimals)
  return Number(v / d) + Number(v % d) / Number(d)
}

/** Whole days from `now` until `date` (ceil), using UTC calendar days. */
export function daysUntil(date: Date, now: Date = new Date()): number {
  const a = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const b = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  return Math.round((b - a) / DAY_MS)
}

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6
}

export interface CircleEvent {
  circleId: string
  circleName: string
  round: number
  kind: 'pay' | 'collect'
  date: Date
  /** US dollars: the share to pay, or the pot to collect. */
  amountUsd: number
}

/**
 * The soonest round (due today or later) across Circles the member belongs to.
 * kind is 'collect' when the member is that round's collector, otherwise 'pay'.
 */
export function nextCircleEvent(circles: Circle[], member: string, now: Date = new Date()): CircleEvent | null {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  let best: CircleEvent | null = null
  for (const c of circles) {
    if (!c.members.includes(member)) continue
    for (let r = 1; r <= c.members.length; r++) {
      const date = roundDueDate(c, r)
      if (date.getTime() < today) continue
      const collect = c.members[r - 1] === member
      const ev: CircleEvent = {
        circleId: c.id,
        circleName: c.name,
        round: r,
        kind: collect ? 'collect' : 'pay',
        date,
        amountUsd: collect ? potUsd(c) : c.amountUsd,
      }
      if (!best || date < best.date) best = ev
      break
    }
  }
  return best
}

/** Next round in which `member` collects (today or later), across Circles. */
export function nextPayout(circles: Circle[], member: string, now: Date = new Date()): CircleEvent | null {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  let best: CircleEvent | null = null
  for (const c of circles) {
    const r = payoutRoundFor(c, member)
    if (r === null) continue
    const date = roundDueDate(c, r)
    if (date.getTime() < today) continue
    if (!best || date < best.date)
      best = { circleId: c.id, circleName: c.name, round: r, kind: 'collect', date, amountUsd: potUsd(c) }
  }
  return best
}

/**
 * Headline for the next Circle event on Home. A Circle with no dollar share set ($0) has nothing
 * to pay or collect, so it never says "You collect a $0.00 payout".
 */
export function circleEventText(ev: Pick<CircleEvent, 'kind' | 'amountUsd'>): string {
  if (!(ev.amountUsd > 0))
    return ev.kind === 'collect' ? 'Your turn to collect · no contribution set' : 'No contribution set'
  const usd = formatUsd(ev.amountUsd)
  return ev.kind === 'collect' ? `You collect a ${usd} payout` : `Pay your ${usd} share`
}

/** The next event of each Circle the member is in (today or later), soonest first. Home's dated rows. */
export function upcomingCircleEvents(
  circles: Circle[],
  member: string,
  now: Date = new Date(),
  limit = 3,
): CircleEvent[] {
  const out: CircleEvent[] = []
  for (const c of circles) {
    const ev = nextCircleEvent([c], member, now)
    if (ev) out.push(ev)
  }
  return out.sort((a, b) => a.date.getTime() - b.date.getTime()).slice(0, limit)
}

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

/**
 * One dated row on Home: the day tile (UTC, like every round date), a title, a subline and the
 * button. A Circle with no dollar share set never offers "Pay now" and never shows "$0.00".
 */
export function circleEventRow(
  ev: CircleEvent,
  now: Date = new Date(),
): { weekday: string; day: string; title: string; subtitle: string; action: 'pay' | 'view' } {
  const set = ev.amountUsd > 0
  const usd = formatUsd(ev.amountUsd)
  const d = daysUntil(ev.date, now)
  const when = d <= 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`
  const title =
    ev.kind === 'collect'
      ? `Your turn to collect from ${ev.circleName}`
      : set
        ? `Pay ${usd} to ${ev.circleName}`
        : `${ev.circleName} round ${ev.round}`
  const what = !set ? 'no contribution set' : ev.kind === 'collect' ? `${usd} payout` : `${usd} share`
  return {
    weekday: WEEKDAYS[ev.date.getUTCDay()],
    day: String(ev.date.getUTCDate()),
    title,
    subtitle: `Round ${ev.round} · ${what} · ${when}`,
    action: ev.kind === 'pay' && set ? 'pay' : 'view',
  }
}
