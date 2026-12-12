/**
 * The single next action for a Circle, in plain words: what the "Now" card at the top of a Circle
 * says and what the status chip in the Circles list shows. Pure (dates injected), unit-tested.
 */
import type { CirclePayment } from '../chain/payments'
import { roundStatus } from '../chain/payments'
import { amountForRound, currentRound, daysUntil, payoutRoundFor, roundDueDate } from './rounds'
import { shortDay, weekdayDay } from './summary'
import { Circle } from './types'

export type NowKind = 'invite' | 'pay' | 'waiting' | 'collect' | 'paid' | 'upcoming' | 'done' | 'no_share'

export interface NowAction {
  kind: NowKind
  /** One line, e.g. "Pay $0.10 to Gwin by Sat, Dec 12". */
  title: string
  /** A short second line, or null. */
  detail: string | null
  /** Short label for the Circles list chip. */
  chip: string
  /** Round the action is about (for the Pay button). */
  round: number
}

export function nowAction(
  circle: Circle,
  payments: CirclePayment[] | undefined,
  me: string | null,
  nameOf: (a: string) => string,
  now: Date = new Date(),
): NowAction {
  const info = currentRound(circle, now)
  const round = info.round
  if (circle.members.length < 2)
    return {
      kind: 'invite',
      title: 'Invite members to start',
      detail: 'Share the invite below. The Circle starts when someone joins.',
      chip: 'Invite',
      round,
    }
  if (info.stage === 'completed')
    return { kind: 'done', title: 'All rounds are done', detail: null, chip: 'Done', round }
  const share = amountForRound(circle, round)
  if (!(share > 0)) return { kind: 'no_share', title: 'No contribution set', detail: null, chip: 'No share', round }
  const st = roundStatus(circle, payments ?? [], round)
  const owed = st.paid.length + st.unpaid.length
  const due = info.dueDate
  const whenDue = daysUntil(due, now) >= 0 ? `by ${weekdayDay(due)}` : `now (due ${shortDay(due)})`
  const collector = info.recipient === me ? 'you' : nameOf(info.recipient)
  if (me && st.unpaid.includes(me))
    return {
      kind: 'pay',
      title: `Pay ${usdCents(share)} to ${collector} ${whenDue}`,
      detail: `Round ${round} of ${circle.members.length}`,
      chip: 'Pay now',
      round,
    }
  const waitingLine = st.unpaid.length ? `Waiting for ${st.unpaid.length} of ${owed} to pay` : null
  if (me && info.recipient === me)
    return st.unpaid.length
      ? { kind: 'collect', title: waitingLine!, detail: `You collect this round`, chip: 'You collect', round }
      : {
          kind: 'collect',
          title: 'Everyone paid. Your payout is in',
          detail: `Round ${round} of ${circle.members.length}`,
          chip: 'You collect',
          round,
        }
  if (st.unpaid.length)
    return {
      kind: 'waiting',
      title: waitingLine!,
      detail: `${capital(collector)} collects this round`,
      chip: 'Waiting',
      round,
    }
  const mine = me ? payoutRoundFor(circle, me) : null
  if (mine && mine > round)
    return {
      kind: 'upcoming',
      title: `You collect next on ${shortDay(roundDueDate(circle, mine))}`,
      detail: info.nextDueDate ? `Next round starts ${shortDay(info.nextDueDate)}` : null,
      chip: 'Paid',
      round,
    }
  return {
    kind: 'paid',
    title: info.nextDueDate ? `All paid. Next round ${shortDay(info.nextDueDate)}` : 'All paid this round',
    detail: info.nextRecipient ? `${capital(nameOf(info.nextRecipient))} collects next` : null,
    chip: 'Paid',
    round,
  }
}

/** "$0.10", "$1,250.00": a Circle share is in whole cents. */
export const usdCents = (n: number) =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
