/**
 * Prediction rounds (pure helpers). Friends in a Circle stake USDC on where SOL or BTC will be at a
 * set time; the closest guess takes the whole pot. Each stake is a memo'd USDC transfer to the Teza8
 * escrow wallet; the Teza8 Worker settles finished rounds at the CoinGecko price and pays the winner.
 *
 *   orbit:p1 new id=<id> c=<circleId> a=<sol|btc> lock=<unix> end=<unix> g=<guessUsd>
 *   orbit:p1 join id=<id> g=<guessUsd>
 */
export const PRED_PREFIX = 'orbit:p1'
export type PredAsset = 'sol' | 'btc'
export const PRED_ASSETS: Record<PredAsset, { coingeckoId: string; label: string }> = {
  sol: { coingeckoId: 'solana', label: 'SOL' },
  btc: { coingeckoId: 'bitcoin', label: 'BTC' },
}
export const PRED_DURATIONS = [
  { id: '15m', label: '15 min', seconds: 15 * 60 },
  { id: '1h', label: '1 hour', seconds: 3600 },
  { id: '4h', label: '4 hours', seconds: 4 * 3600 },
  { id: '24h', label: '24 hours', seconds: 86_400 },
] as const
export type PredDurationId = (typeof PRED_DURATIONS)[number]['id']
export const MIN_STAKE_USDC = 0.1
export const MAX_STAKE_USDC = 10_000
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
}): string {
  return `${PRED_PREFIX} new id=${r.id} c=${r.circleId} a=${r.asset} lock=${r.lock} end=${r.end} g=${guessToString(r.guess)}`
}

export function buildJoinMemo(id: string, guess: number): string {
  return `${PRED_PREFIX} join id=${id} g=${guessToString(guess)}`
}

/** USDC amount typed by the user -> base units (6 decimals). Throws a readable error. */
export function stakeToRaw(text: string): bigint {
  const t = text.trim().replace(/^\$/, '')
  if (!/^\d+(\.\d{1,6})?$/.test(t)) throw new Error('Enter a stake in USDC, like 5')
  const v = Number(t)
  if (v < MIN_STAKE_USDC) throw new Error(`The smallest stake is ${MIN_STAKE_USDC} USDC`)
  if (v > MAX_STAKE_USDC) throw new Error(`The largest stake is ${MAX_STAKE_USDC} USDC`)
  const [w, f = ''] = t.split('.')
  return BigInt(w) * 1_000_000n + BigInt((f + '000000').slice(0, 6))
}

/** SOL to add to a stake: enough to keep the escrow on chain, plus the payout fee. */
export function tipFor(escrowLamports: bigint): bigint {
  const topUp = escrowLamports < ESCROW_MIN_LAMPORTS ? ESCROW_MIN_LAMPORTS - escrowLamports : 0n
  return topUp + FEE_TIP_LAMPORTS
}

export interface PredEntry {
  player: string
  guess: number
  stakeUsdc: number
  signature: string
}
export interface PredRound {
  id: string
  circleId: string
  asset: PredAsset
  coingeckoId: string
  createdAt: number
  lock: number
  end: number
  status: 'open' | 'locked' | 'settling' | 'settled'
  potUsdc: number
  entries: PredEntry[]
  settled: { kind: 'paid' | 'refund'; priceUsd: number | null; winners: string[]; signature: string } | null
}

export function timeLeft(untilS: number, nowS: number): string {
  const s = Math.max(0, untilS - nowS)
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
  if (s >= 60) return `${Math.floor(s / 60)}m ${s % 60}s`
  return `${s}s`
}
