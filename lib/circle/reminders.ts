import { Circle } from './types'
import { formatUsdCents } from '../pricing'
import { amountForRound, payoutRoundFor, potUsd, recipientForRound, roundDueDate, totalRounds } from './rounds'

export interface PlannedReminder {
  id: string
  date: Date
  title: string
  body: string
}

/** Reminders for one member of one Circle: "payment due tomorrow" and "you collect today" (09:00 UTC). */
export function plannedReminders(circle: Circle, me: string, now = new Date(), labelOf: (a: string) => string = short) {
  const out: PlannedReminder[] = []
  const myRound = payoutRoundFor(circle, me)
  if (myRound === null) return out
  for (let r = 1; r <= totalRounds(circle); r++) {
    const due = roundDueDate(circle, r)
    const dayBefore = new Date(due.getTime() - 86_400_000 + 9 * 3_600_000)
    const dayOf = new Date(due.getTime() + 9 * 3_600_000)
    if (r === myRound) {
      if (dayOf > now)
        out.push({
          id: `${circle.id}:${r}:collect`,
          date: dayOf,
          title: 'You collect today',
          body: `It's your turn in ${circle.name}. The pot is ${formatUsdCents(potUsd(circle, r))}.`,
        })
    } else if (dayBefore > now) {
      out.push({
        id: `${circle.id}:${r}:due`,
        date: dayBefore,
        title: `${circle.name}: payment due tomorrow`,
        body: `Round ${r}: send your ${formatUsdCents(amountForRound(circle, r))} share to ${labelOf(recipientForRound(circle, r))} in any supported token. Open Teza8 to pay.`,
      })
    }
  }
  return out
}

function short(a: string) {
  return `${a.slice(0, 4)}…${a.slice(-4)}`
}
