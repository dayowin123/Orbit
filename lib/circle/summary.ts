/**
 * What a Circle's summary card shows: where it stands, how much of this round is paid, and the
 * next payout. Pure (dates injected), so it is unit-tested.
 */
import type { CirclePayment } from '../chain/payments'
import { roundStatus } from '../chain/payments'
import { currentRound, payoutRoundFor, potUsd, roundDueDate, totalRounds } from './rounds'
import { Circle } from './types'

export interface CircleSummary {
  /** "Round 2 of 4", "Starts Dec 12", "Completed", "Waiting for members". */
  status: string
  stage: 'waiting' | 'not_started' | 'active' | 'completed'
  round: number
  rounds: number
  /** Members who have paid this round, and how many owe it (everyone but the collector). */
  paid: number
  owed: number
  /** 0..1, paid / owed. */
  progress: number
  payoutUsd: number
  /** Who collects this round and when (the round's due date). */
  collector: string
  payoutDate: Date
  /** The round the viewer collects in, and its date, if they are a member. */
  myRound: number | null
  myDate: Date | null
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "Dec 12" in UTC (round dates are UTC days). */
export const shortDay = (d: Date) => `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`

export const cadenceLabel = (c: Circle['cadence']) => (c === 'weekly' ? 'Weekly' : 'Every 2 weeks')

export function circleSummary(
  circle: Circle,
  payments: CirclePayment[] | undefined,
  me: string | null,
  now: Date = new Date(),
): CircleSummary {
  const info = currentRound(circle, now)
  const rounds = totalRounds(circle)
  const st = roundStatus(circle, payments ?? [], info.round)
  const owed = st.paid.length + st.unpaid.length
  const waiting = circle.members.length < 2
  const stage = waiting ? 'waiting' : info.stage
  const status =
    stage === 'waiting'
      ? 'Waiting for members'
      : stage === 'not_started'
        ? `Starts ${shortDay(info.dueDate)}`
        : stage === 'completed'
          ? 'Completed'
          : `Round ${info.round} of ${rounds}`
  const myRound = me ? payoutRoundFor(circle, me) : null
  return {
    status,
    stage,
    round: info.round,
    rounds,
    paid: st.paid.length,
    owed,
    progress: owed > 0 ? st.paid.length / owed : 0,
    payoutUsd: potUsd(circle, info.round),
    collector: info.recipient,
    payoutDate: info.dueDate,
    myRound,
    myDate: myRound ? roundDueDate(circle, myRound) : null,
  }
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** "Mon, Dec 14" in UTC (round dates are UTC days). */
export const weekdayDay = (d: Date) => `${WEEKDAY_SHORT[d.getUTCDay()]}, ${shortDay(d)}`

/** "5 members · weekly" for the Circle screen header. */
export function membersLine(circle: Pick<Circle, 'members' | 'cadence'>): string {
  const n = circle.members.length
  return `${n} member${n === 1 ? '' : 's'} · ${circle.cadence === 'weekly' ? 'weekly' : 'every 2 weeks'}`
}
