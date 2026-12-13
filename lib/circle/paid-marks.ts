/**
 * "Paid" marks (pure, unit-tested). Right after the wallet signs a Circle payment, the phone marks
 * that round paid for this member, so Home's "Pay now" row disappears at once instead of waiting for
 * the next chain read. Once the payment is found on chain the chain is the answer; a mark that never
 * shows up on chain (a payment that failed after signing) stops counting after MARK_GRACE_MS.
 */
import type { CirclePayment } from '../chain/payments'

export interface PaidMark {
  circleId: string
  round: number
  payer: string
  signature: string
  /** ms since epoch, when the wallet returned the signature */
  at: number
}

export const MARK_GRACE_MS = 20 * 60_000
const KEEP_MS = 3 * 86_400_000

export function addPaidMark(list: readonly PaidMark[], mark: PaidMark, nowMs = Date.now()): PaidMark[] {
  return [
    ...pruneMarks(list, nowMs).filter(
      (m) => !(m.circleId === mark.circleId && m.round === mark.round && m.payer === mark.payer),
    ),
    mark,
  ].slice(-100)
}

export function pruneMarks(list: readonly PaidMark[], nowMs = Date.now()): PaidMark[] {
  return list.filter((m) => m && typeof m.circleId === 'string' && nowMs - m.at < KEEP_MS)
}

/** True when this member's share for the round is paid: seen on chain, or signed moments ago. */
export function isRoundPaid(
  circleId: string,
  round: number,
  me: string,
  payments: readonly CirclePayment[] | undefined,
  marks: readonly PaidMark[],
  nowMs = Date.now(),
): boolean {
  if (payments?.some((p) => p.round === round && p.payer === me)) return true
  const mark = marks.find((m) => m.circleId === circleId && m.round === round && m.payer === me)
  if (!mark) return false
  // On chain by signature (memo round mismatch aside) or still inside the grace window.
  if (payments?.some((p) => p.signature === mark.signature)) return true
  return nowMs - mark.at < MARK_GRACE_MS
}
