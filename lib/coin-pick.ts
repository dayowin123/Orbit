/**
 * Which coin to pay a Circle share with (pure, unit-tested). The Pay screen opens on a coin the
 * person actually holds enough of (USDC first, then SOL), greys out the rest with "You have 0 USDC",
 * and checks the balance again before the wallet opens, so Phantom never shows a payment that
 * cannot go through.
 */
import { PayTokenSymbol } from './tokens'

/** SOL kept back when paying in SOL (network fee and the wallet's rent-exempt minimum). */
export const SOL_PAY_RESERVE_LAMPORTS = 1_000_000n
/** SOL needed for the network fee when paying with a token. */
export const SPL_FEE_LAMPORTS = 10_000n

export interface CoinOption {
  symbol: PayTokenSymbol
  /** Balance in base units; null while it is still loading. */
  balanceRaw: bigint | null
  /** Amount the share costs in this coin, in base units; null when there is no price yet. */
  needRaw: bigint | null
  decimals: number
}

export interface CoinState {
  symbol: PayTokenSymbol
  enough: boolean
  /** Known not to be enough (balances loaded): the chip is greyed out. */
  disabled: boolean
  /** "You have 0 USDC" for a greyed-out chip. */
  note: string | null
}

export function formatRaw(raw: bigint, decimals: number): string {
  const d = 10n ** BigInt(decimals)
  const whole = raw / d
  const frac = (raw % d).toString().padStart(decimals, '0').slice(0, Math.min(decimals, 6)).replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : `${whole}`
}

export function coinStates(options: CoinOption[], solBalanceRaw: bigint | null): CoinState[] {
  return options.map((o) => {
    if (o.balanceRaw === null) return { symbol: o.symbol, enough: false, disabled: false, note: null }
    const have = `You have ${formatRaw(o.balanceRaw, o.decimals)} ${o.symbol}`
    if (o.balanceRaw === 0n) return { symbol: o.symbol, enough: false, disabled: true, note: have }
    if (o.needRaw === null) return { symbol: o.symbol, enough: true, disabled: false, note: null }
    const isSol = o.symbol === 'SOL'
    const enough = isSol
      ? o.balanceRaw >= o.needRaw + SOL_PAY_RESERVE_LAMPORTS
      : o.balanceRaw >= o.needRaw && (solBalanceRaw === null || solBalanceRaw >= SPL_FEE_LAMPORTS)
    let note: string | null = null
    if (!enough)
      note = !isSol && o.balanceRaw >= o.needRaw ? 'Needs a little SOL for the network fee' : `${have}, not enough`
    return { symbol: o.symbol, enough, disabled: !enough, note }
  })
}

/**
 * Default coin: the one asked for (a voice command, a link) if it is enough, else USDC, else SOL,
 * else any coin that is enough. While balances load, USDC. When nothing is enough, the first coin.
 */
export function pickDefaultCoin(states: CoinState[], wanted?: string | null): PayTokenSymbol {
  const ok = (s: string) => states.find((x) => x.symbol === s)?.enough
  if (wanted && ok(wanted)) return wanted as PayTokenSymbol
  if (ok('USDC')) return 'USDC'
  if (ok('SOL')) return 'SOL'
  const any = states.find((s) => s.enough)
  if (any) return any.symbol
  const loading = states.every((s) => !s.disabled)
  if (loading && wanted && states.some((s) => s.symbol === wanted)) return wanted as PayTokenSymbol
  return (states.find((s) => s.symbol === 'USDC') ?? states[0]).symbol
}

/** Last check before the wallet opens. Returns a readable problem, or null when the payment can go. */
export function balanceProblem(o: CoinOption, solBalanceRaw: bigint | null, needRaw: bigint): string | null {
  const [s] = coinStates([{ ...o, needRaw }], solBalanceRaw)
  if (s.enough || o.balanceRaw === null) return null
  return o.balanceRaw === 0n
    ? `You have 0 ${o.symbol}. Pick a coin you hold, or add ${o.symbol} to Phantom.`
    : (s.note ?? `Not enough ${o.symbol} for this payment.`)
}
