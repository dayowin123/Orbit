/**
 * Host-only Circle edits (pure, unit-tested). The host can rename the Circle, change the share and
 * the schedule for rounds that have not started yet, and remove a member who has not paid and has
 * not collected. Rounds already under way keep their terms, so payments already made stay valid.
 * The change is shared through Circle sync, which only accepts it from the host's phone.
 */
import type { CirclePayment } from '../chain/payments'
import { amountForRound, currentRound, roundDueDate, segmentsOf } from './rounds'
import { Cadence, Circle, isCadence, TermSegment } from './types'

export interface CircleEdit {
  name?: string
  amountUsd?: number
  cadence?: Cadence
  /** YYYY-MM-DD due date of the first round the new terms apply to. */
  nextDate?: string
}

const ymd = (d: Date) => d.toISOString().slice(0, 10)

/** First round whose terms the host may still change (null when every round has started). */
export function firstEditableRound(circle: Circle, now: Date = new Date()): number | null {
  const info = currentRound(circle, now)
  if (info.stage === 'not_started') return 1
  if (info.stage === 'completed') return null
  return info.round < circle.members.length ? info.round + 1 : null
}

export function validName(name: string): string | null {
  const n = name.trim()
  if (!n) return 'Give the Circle a name'
  if (n.length > 40) return 'Use 40 characters or fewer'
  return null
}

export function validShare(usd: number): string | null {
  if (!Number.isFinite(usd) || usd < 0.01 || usd > 1_000_000) return 'Share must be between $0.01 and $1,000,000'
  if (Math.abs(Math.round(usd * 100) - usd * 100) > 1e-6) return 'Use whole cents, like 20 or 12.50'
  return null
}

/**
 * Applies the host's edit. Changes to the share, cadence or date start at `firstEditableRound`;
 * earlier rounds keep their terms (stored as schedule segments). Throws a readable error.
 */
export function applyHostEdit(circle: Circle, edit: CircleEdit, now: Date = new Date()): Circle {
  let next: Circle = { ...circle }
  if (edit.name !== undefined) {
    const err = validName(edit.name)
    if (err) throw new Error(err)
    next.name = edit.name.trim()
  }
  const from = firstEditableRound(circle, now)
  const cur = from ? amountForRound(circle, from) : circle.amountUsd
  const curCadence = from
    ? segmentsOf(circle)
        .filter((s) => s.from <= from)
        .pop()!.cadence
    : circle.cadence
  const curDate = from ? ymd(roundDueDate(circle, from)) : null
  const amountUsd = edit.amountUsd ?? cur
  const cadence = edit.cadence ?? curCadence
  const date = edit.nextDate ?? curDate
  const termsChanged = amountUsd !== cur || cadence !== curCadence || date !== curDate
  if (!termsChanged) return next
  if (!from) throw new Error('Every round has started, so the share and schedule can no longer change')
  const err = validShare(amountUsd)
  if (err) throw new Error(err)
  if (!isCadence(cadence)) throw new Error('Pick weekly, every 2 weeks, or 1 to 365 days')
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new Error('Pick a valid date')
  const dateMs = Date.parse(`${date}T00:00:00Z`)
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  if (from > 1) {
    const prevDue = roundDueDate(circle, from - 1).getTime()
    if (dateMs <= prevDue) throw new Error('The next round must start after the current round')
  }
  if (dateMs < today) throw new Error('Pick today or a later date')
  if (from === 1) {
    // Nothing has started: the new terms simply replace the old ones.
    delete next.schedule
    next = { ...next, amountUsd, cadence, startDate: date }
    return next
  }
  const kept = segmentsOf(circle).filter((s) => s.from < from)
  const seg: TermSegment = { from, amountUsd, cadence, date }
  const schedule = [...kept, seg]
  return { ...next, schedule, amountUsd, cadence, startDate: schedule[0].date }
}

/**
 * Members the host may remove: not the host, no verified payment in any round, and their payout
 * round has not started (so nobody has paid them and the order of earlier rounds stays the same).
 */
export function removableMembers(
  circle: Circle,
  payments: CirclePayment[],
  host: string,
  now: Date = new Date(),
): string[] {
  const info = currentRound(circle, now)
  const paid = new Set(payments.map((p) => p.payer))
  return circle.members.filter((m, i) => {
    if (m === host || paid.has(m)) return false
    if (info.stage === 'completed') return false
    if (info.stage === 'not_started') return true
    return i + 1 > info.round
  })
}

/** Removes a member (see removableMembers). Later collectors move up one round. */
export function removeMember(circle: Circle, member: string): Circle {
  if (!circle.members.includes(member)) throw new Error('That wallet is not in this Circle')
  if (circle.members.length <= 1) throw new Error('A Circle needs at least one member')
  return { ...circle, members: circle.members.filter((m) => m !== member) }
}

/** True when an edit changed anything members see (name, share, schedule). */
export function termsDiffer(a: Circle, b: Circle): boolean {
  return (
    a.name !== b.name ||
    a.amountUsd !== b.amountUsd ||
    a.cadence !== b.cadence ||
    a.startDate !== b.startDate ||
    JSON.stringify(a.schedule ?? null) !== JSON.stringify(b.schedule ?? null)
  )
}

export const editDateDefault = (circle: Circle, now: Date = new Date()): string | null => {
  const from = firstEditableRound(circle, now)
  if (!from) return null
  const d = roundDueDate(circle, from)
  return ymd(new Date(Math.max(d.getTime(), Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))))
}
