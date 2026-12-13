/**
 * Prediction rounds (pure helpers). Friends in a Circle stake SOL (default) or USDC on where SOL or
 * BTC will be at a set time; the closest guess takes the whole pot, paid in the coin staked. Each
 * stake is a memo'd transfer to the Teza8 escrow wallet; the Teza8 Worker settles finished rounds
 * at the CoinGecko price and pays the winner.
 *
 *   orbit:p1 new id=<id> c=<circleId> a=<sol|btc> lock=<unix> end=<unix> g=<guessUsd> [k=sol]
 *   orbit:p1 join id=<id> g=<guessUsd>
 *
 * `k=sol` marks a SOL-staked round; no `k` is USDC, which is how every earlier round reads.
 */
export const PRED_PREFIX = 'orbit:p1'
export type PredAsset = 'sol' | 'btc'
export const PRED_ASSETS: Record<PredAsset, { coingeckoId: string; label: string }> = {
  sol: { coingeckoId: 'solana', label: 'SOL' },
  btc: { coingeckoId: 'bitcoin', label: 'BTC' },
}
/** Round lengths. Guesses close halfway, so a 5 min round takes entries for 2.5 min. */
export const PRED_DURATIONS = [
  { id: '5m', label: '5 min', seconds: 5 * 60 },
  { id: '15m', label: '15 min', seconds: 15 * 60 },
  { id: '1h', label: '1 hour', seconds: 3600 },
  { id: '2h', label: '2 hours', seconds: 2 * 3600 },
  { id: '4h', label: '4 hours', seconds: 4 * 3600 },
  { id: '24h', label: '24 hours', seconds: 86_400 },
] as const
export type PredDurationId = (typeof PRED_DURATIONS)[number]['id']
export const MIN_STAKE_USDC = 0.1
export const MAX_STAKE_USDC = 10_000
export type PredCoin = 'sol' | 'usdc'
export const PRED_COINS: Record<
  PredCoin,
  { label: string; decimals: number; min: number; max: number; mint: string | null }
> = {
  sol: { label: 'SOL', decimals: 9, min: 0.001, max: 100, mint: null },
  usdc: {
    label: 'USDC',
    decimals: 6,
    min: MIN_STAKE_USDC,
    max: MAX_STAKE_USDC,
    mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  },
}
export const DEFAULT_PRED_COIN: PredCoin = 'sol'
/** Entries close this many seconds before the cutoff (the server refuses the same window). */
export const ENTRY_MARGIN_S = 5
/** SOL every stake adds to the escrow so it can pay the winner's network fee (you never fund it). */
export const FEE_TIP_LAMPORTS = 20_000n
/** The escrow must hold this much SOL to exist on chain; the first stake tops it up. */
export const ESCROW_MIN_LAMPORTS = 1_000_000n

/** Guesses close halfway through the round, so nobody can wait for the answer. */
export function roundTimes(nowS: number, durationS: number): { lock: number; end: number } {
  const end = nowS + durationS
  return { lock: nowS + Math.floor(durationS / 2), end }
}

export function newRoundId(rand: () => number = Math.random): string {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789'
  let s = ''
  for (let i = 0; i < 8; i++) s += a[Math.floor(rand() * a.length)]
  return s
}

export function guessToString(g: number): string {
  if (!(g > 0) || !Number.isFinite(g)) throw new Error('Enter a price above zero')
  const s = g >= 1000 ? g.toFixed(2) : g.toFixed(4)
  return s.replace(/\.?0+$/, '')
}

export function buildNewRoundMemo(r: {
  id: string
  circleId: string
  asset: PredAsset
  lock: number
  end: number
  guess: number
  coin?: PredCoin
}): string {
  const base = `${PRED_PREFIX} new id=${r.id} c=${r.circleId} a=${r.asset} lock=${r.lock} end=${r.end} g=${guessToString(r.guess)}`
  return r.coin === 'sol' ? `${base} k=sol` : base
}

export function buildJoinMemo(id: string, guess: number): string {
  return `${PRED_PREFIX} join id=${id} g=${guessToString(guess)}`
}

/** Stake typed by the user -> base units of the coin (USDC 6 decimals, SOL 9). Throws a readable error. */
export function stakeToRaw(text: string, coin: PredCoin = 'usdc'): bigint {
  const c = PRED_COINS[coin]
  const t = text.trim().replace(/^\$/, '')
  const re = new RegExp(`^\\d+(\\.\\d{1,${c.decimals}})?$`)
  if (!re.test(t)) throw new Error(`Enter a stake in ${c.label}, like ${coin === 'sol' ? '0.05' : '5'}`)
  const v = Number(t)
  if (v < c.min) throw new Error(`The smallest stake is ${c.min} ${c.label}`)
  if (v > c.max) throw new Error(`The largest stake is ${c.max} ${c.label}`)
  const [w, f = ''] = t.split('.')
  const scale = 10n ** BigInt(c.decimals)
  return BigInt(w) * scale + BigInt((f + '0'.repeat(c.decimals)).slice(0, c.decimals))
}

/** True while a stake can still enter (the client locks a few seconds before the cutoff). */
export function entryOpen(lockS: number, nowS: number): boolean {
  return nowS < lockS - ENTRY_MARGIN_S
}

/** Coin a round was staked in (rounds from older servers are USDC). */
export const roundCoin = (r: Pick<PredRound, 'coin'>): PredCoin => (r.coin === 'sol' ? 'sol' : 'usdc')
/** Pot in the round's coin (older servers only send potUsdc). */
export const roundPot = (r: Pick<PredRound, 'pot' | 'potUsdc'>): number => r.pot ?? r.potUsdc ?? 0
export const entryStake = (e: Pick<PredEntry, 'stake' | 'stakeUsdc'>): number => e.stake ?? e.stakeUsdc ?? 0

/** "0.05 SOL" / "5.00 USDC". */
export function formatStake(amount: number, coin: PredCoin): string {
  return coin === 'sol' ? `${Number(amount.toFixed(4))} SOL` : `${amount.toFixed(2)} USDC`
}

/** SOL to add to a stake: enough to keep the escrow on chain, plus the payout fee. */
export function tipFor(escrowLamports: bigint): bigint {
  const topUp = escrowLamports < ESCROW_MIN_LAMPORTS ? ESCROW_MIN_LAMPORTS - escrowLamports : 0n
  return topUp + FEE_TIP_LAMPORTS
}

export interface PredEntry {
  player: string
  guess: number
  /** Stake in the round's coin. */
  stake?: number
  stakeUsdc: number
  signature: string
}
export interface PredRound {
  id: string
  circleId: string
  asset: PredAsset
  coin?: PredCoin
  coingeckoId: string
  createdAt: number
  lock: number
  end: number
  status: 'open' | 'locked' | 'settling' | 'settled'
  /** Pot in the round's coin. */
  pot?: number
  potUsdc: number
  entries: PredEntry[]
  settled: { kind: 'paid' | 'refund'; priceUsd: number | null; winners: string[]; signature: string } | null
  /** Sent by servers from round 13: who won, their guess, the final price and each payout. */
  result?: PredResult | null
}

export interface PredResult {
  kind: 'paid' | 'refund'
  reason: 'closest' | 'tie' | 'solo'
  priceUsd: number | null
  winners: { player: string; guess: number; amount: number }[]
  refunds: { player: string; guess: number; amount: number }[]
  pot: number
  signature: string
}

export function timeLeft(untilS: number, nowS: number): string {
  const s = Math.max(0, untilS - nowS)
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
  if (s >= 60) return `${Math.floor(s / 60)}m ${s % 60}s`
  return `${s}s`
}

// ---------- one open round per Circle (round 13) ----------

/** The round people can still join in this Circle (oldest open one), or null. */
export function openRoundOf(rounds: PredRound[] | undefined, nowS: number): PredRound | null {
  return (
    [...(rounds ?? [])]
      .filter((r) => r.status === 'open' && entryOpen(r.lock, nowS))
      .sort((a, b) => a.createdAt - b.createdAt)[0] ?? null
  )
}

/** Shown on an open round that only has one player so far. */
export const SOLO_WAITING = 'Waiting for others to join, a solo round returns your stake'

export function soloNotice(r: Pick<PredRound, 'status' | 'entries' | 'lock'>, nowS: number): string | null {
  return r.status === 'open' && entryOpen(r.lock, nowS) && r.entries.length < 2 ? SOLO_WAITING : null
}

/** "5 min" for a round, from its start and end (nearest offered length). */
export function durationLabel(r: Pick<PredRound, 'createdAt' | 'end'>): string {
  const len = r.end - r.createdAt
  let best: (typeof PRED_DURATIONS)[number] = PRED_DURATIONS[0]
  for (const d of PRED_DURATIONS) if (Math.abs(d.seconds - len) < Math.abs(best.seconds - len)) best = d
  return best.label
}

/** "2:35 PM" in the phone's time zone (injectable for tests). */
export function clockTime(unixS: number, locale?: string, timeZone?: string): string {
  return new Date(unixS * 1000).toLocaleTimeString(locale ?? 'en-US', {
    hour: 'numeric',
    minute: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  })
}

export interface PredictionAlert {
  roundId: string
  circleId: string
  title: string
  body: string
  /** teza8://circle/<id>?tab=predict&round=<roundId> */
  path: string
}

/**
 * New-round alerts: open rounds in the user's Circles that this phone has not announced yet, that
 * the user did not start and has not joined. Pure; `seen` is the ids announced before.
 */
export function newPredictionAlerts(
  open: PredRound[],
  seen: readonly string[],
  me: string | null,
  circleName: (id: string) => string | null,
  nowS: number,
  time: (unixS: number) => string = (t) => clockTime(t),
): PredictionAlert[] {
  const done = new Set(seen)
  const out: PredictionAlert[] = []
  for (const r of open) {
    if (done.has(r.id) || !entryOpen(r.lock, nowS)) continue
    if (me && r.entries.some((e) => e.player === me)) continue
    const name = circleName(r.circleId)
    if (!name) continue
    const asset = PRED_ASSETS[r.asset]?.label ?? r.asset.toUpperCase()
    out.push({
      roundId: r.id,
      circleId: r.circleId,
      title: `New prediction in ${name}: ${asset} in ${durationLabel(r)}. Join before ${time(r.lock - ENTRY_MARGIN_S)}`,
      body: `${r.entries.length} in so far. Closest guess takes the pot.`,
      path: `circle/${r.circleId}?tab=predict&round=${r.id}`,
    })
  }
  return out
}

/** Ids to remember after announcing: the old list plus every open round seen now (capped). */
export function rememberSeen(seen: readonly string[], open: PredRound[], max = 300): string[] {
  return [...new Set([...seen, ...open.map((r) => r.id)])].slice(-max)
}

export interface ResultView {
  headline: string
  lines: string[]
  explorerSignature: string | null
}

/**
 * The result card of a settled round in plain words: who won, their guess, the final price and
 * the payout, or why the stake came back. Works with servers that send `result` and older ones.
 */
export function resultView(r: PredRound, nameOf: (a: string) => string): ResultView | null {
  if (!r.settled) return null
  const coin = roundCoin(r)
  const asset = PRED_ASSETS[r.asset]?.label ?? r.asset.toUpperCase()
  const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const res = r.result
  const price = res?.priceUsd ?? r.settled.priceUsd
  const priceLine = price != null && Number.isFinite(price) ? `Final ${asset} price ${usd(price)} (CoinGecko)` : null
  if ((res?.kind ?? r.settled.kind) === 'refund') {
    const who = res?.refunds[0]?.player ?? r.entries[0]?.player
    const amount = res?.refunds[0]?.amount ?? (r.entries[0] ? entryStake(r.entries[0]) : roundPot(r))
    return {
      headline: 'Stake returned',
      lines: [
        'Nobody else joined before entries closed, so there was no one to play against.',
        `${who ? `${nameOf(who)} got ` : ''}${formatStake(amount, coin)} back.`,
      ],
      explorerSignature: r.settled.signature,
    }
  }
  const winners =
    res?.winners ??
    r.entries
      .filter((e) => r.settled!.winners.includes(e.player))
      .map((e, _i, all) => ({ player: e.player, guess: e.guess, amount: roundPot(r) / Math.max(1, all.length) }))
  const lines: string[] = []
  if (priceLine) lines.push(priceLine)
  for (const w of winners)
    lines.push(`${nameOf(w.player)} guessed ${usd(w.guess)} and won ${formatStake(w.amount, coin)}`)
  if (winners.length > 1) lines.push('Tie: the pot was split evenly.')
  return {
    headline:
      winners.length === 1
        ? `${nameOf(winners[0].player)} won ${formatStake(winners[0].amount, coin)}`
        : `${winners.length} winners split ${formatStake(res?.pot ?? roundPot(r), coin)}`,
    lines,
    explorerSignature: r.settled.signature,
  }
}

/** The pre-check before starting a round: an open round means join it instead. */
export class OpenRoundExists extends Error {
  round: PredRound | null
  constructor(round: PredRound | null) {
    super('A prediction is already open in this Circle. Join it instead.')
    this.round = round
  }
}
