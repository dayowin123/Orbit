/**
 * Top up rules (pure, unit-tested): what can move from Phantom to the Teza8 Wallet.
 */
import { Check, checkAmount } from './send'

export const TOPUP_COINS = ['SOL', 'USDC'] as const
export type TopUpCoin = (typeof TOPUP_COINS)[number]

/** SOL the Teza8 Wallet should hold to pay its own network fees. */
export const FEE_FLOOR_LAMPORTS = 2_000_000n
/** SOL added to a USDC top up when the Teza8 Wallet is below the floor. */
export const FEE_TIP_LAMPORTS = 3_000_000n
/** An empty wallet only exists on chain with at least ~0.00089 SOL, so the first SOL top up is 0.001+. */
export const FIRST_SOL_MIN_LAMPORTS = 1_000_000n

export function feeTipFor(coin: TopUpCoin, teza8SolRaw: bigint): bigint {
  return coin === 'USDC' && teza8SolRaw < FEE_FLOOR_LAMPORTS ? FEE_TIP_LAMPORTS : 0n
}

export function topUpCheck(a: {
  coin: TopUpCoin
  amountRaw: bigint | null
  phantomBalanceRaw: bigint
  teza8SolRaw: bigint
  phantomSolRaw?: bigint
}): Check {
  const base = checkAmount(a.amountRaw, a.phantomBalanceRaw, a.coin === 'SOL')
  if (!base.ok)
    return base.error === 'More than your balance' ? { ok: false, error: `You have ${fmt(a)} in Phantom` } : base
  if (a.coin === 'SOL' && a.teza8SolRaw === 0n && (a.amountRaw ?? 0n) < FIRST_SOL_MIN_LAMPORTS)
    return { ok: false, error: 'Top up at least 0.001 SOL the first time' }
  const tip = feeTipFor(a.coin, a.teza8SolRaw)
  if (tip > 0n && a.phantomSolRaw !== undefined && a.phantomSolRaw < tip + 10_000n)
    return { ok: false, error: 'Phantom needs about 0.003 SOL for the fee top up' }
  return { ok: true }
}

function fmt(a: { coin: TopUpCoin; phantomBalanceRaw: bigint }) {
  const d = a.coin === 'SOL' ? 9 : 6
  return `${Number(a.phantomBalanceRaw) / 10 ** d} ${a.coin}`
}
