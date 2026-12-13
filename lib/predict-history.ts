/**
 * The Predict tab's History list (pure, unit-tested): one short line per finished round, newest
 * first, with the details shown when a line is tapped.
 */
import { entryStake, formatStake, PRED_ASSETS, PredRound, roundCoin, roundPot } from './predict'

export const HISTORY_PREVIEW = 5

export interface HistoryRow {
  id: string
  asset: string
  /** "Dec 13, 9:41 PM" on the phone's clock. */
  when: string
  /** "Won 0.002 SOL", "Refunded", "Sam won 0.002 SOL", "2 winners split 0.01 SOL". */
  result: string
  tone: 'win' | 'refund' | 'other'
  /** Final price line, e.g. "Final BTC price $97,120.50", or null when unknown. */
  finalPrice: string | null
  guesses: { name: string; guess: string; stake: string; won: boolean; me: boolean }[]
  note: string | null
  signature: string | null
}

const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** "Dec 13, 9:41 PM" for a unix time in seconds. `timeZone` is for tests; the phone uses its own. */
export function whenLabel(unixS: number, timeZone?: string): string {
  const d = new Date(unixS * 1000)
  const opts = timeZone ? { timeZone } : {}
  const day = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...opts })
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...opts })
  return `${day}, ${time}`
}

/** Rounds that have finished (settled), newest first. */
export function finishedRounds(rounds: readonly PredRound[] | undefined): PredRound[] {
  return [...(rounds ?? [])]
    .filter((r) => r.status === 'settled' && r.settled)
    .sort((a, b) => b.createdAt - a.createdAt)
}

/** Rounds still running (open, guesses closed, or paying out), newest first. */
export function liveRounds(rounds: readonly PredRound[] | undefined): PredRound[] {
  return [...(rounds ?? [])].filter((r) => r.status !== 'settled').sort((a, b) => b.createdAt - a.createdAt)
}

export function historyRow(
  r: PredRound,
  me: string | null,
  nameOf: (a: string) => string,
  timeZone?: string,
): HistoryRow {
  const coin = roundCoin(r)
  const asset = PRED_ASSETS[r.asset]?.label ?? r.asset.toUpperCase()
  const res = r.result
  const kind = res?.kind ?? r.settled?.kind ?? 'paid'
  const price = res?.priceUsd ?? r.settled?.priceUsd ?? null
  const winners =
    res?.winners ??
    r.entries
      .filter((e) => r.settled?.winners.includes(e.player))
      .map((e, _i, all) => ({ player: e.player, guess: e.guess, amount: roundPot(r) / Math.max(1, all.length) }))
  const winnerSet = new Set(winners.map((w) => w.player))
  let result: string
  let tone: HistoryRow['tone'] = 'other'
  let note: string | null = null
  if (kind === 'refund') {
    result = 'Refunded'
    tone = 'refund'
    note = 'Nobody else joined in time, so the stake went back.'
  } else if (winners.length > 1) {
    const mine = winners.find((w) => w.player === me)
    result = mine
      ? `Won ${formatStake(mine.amount, coin)} (tie)`
      : `${winners.length} winners split ${formatStake(res?.pot ?? roundPot(r), coin)}`
    tone = mine ? 'win' : 'other'
    note = 'Tie: the pot was split evenly.'
  } else if (winners.length === 1) {
    const w = winners[0]
    result =
      w.player === me ? `Won ${formatStake(w.amount, coin)}` : `${nameOf(w.player)} won ${formatStake(w.amount, coin)}`
    tone = w.player === me ? 'win' : 'other'
  } else {
    result = 'Finished'
  }
  const sorted = [...r.entries].sort((a, b) =>
    price == null ? 0 : Math.abs(a.guess - price) - Math.abs(b.guess - price),
  )
  return {
    id: r.id,
    asset,
    when: whenLabel(r.end || r.createdAt, timeZone),
    result,
    tone,
    finalPrice: price != null && Number.isFinite(price) ? `Final ${asset} price ${usd(price)}` : null,
    guesses: sorted.map((e) => ({
      name: e.player === me ? 'You' : nameOf(e.player),
      guess: usd(e.guess),
      stake: formatStake(entryStake(e), coin),
      won: kind !== 'refund' && winnerSet.has(e.player),
      me: e.player === me,
    })),
    note,
    signature: r.settled?.signature || res?.signature || null,
  }
}

/**
 * The rows to show: the newest HISTORY_PREVIEW unless `showAll`. A round opened from an alert
 * (`focus`) is always included so tapping the alert finds it.
 */
export function visibleHistory(finished: PredRound[], showAll: boolean, focus?: string | null): PredRound[] {
  if (showAll || finished.length <= HISTORY_PREVIEW) return finished
  const head = finished.slice(0, HISTORY_PREVIEW)
  const f = focus ? finished.find((r) => r.id === focus) : undefined
  return f && !head.includes(f) ? [...head, f] : head
}
