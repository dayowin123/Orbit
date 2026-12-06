/**
 * Dollar share → token amount, priced by CoinGecko.
 *
 * A Circle share is set in US dollars. At pay time Orbit fetches the token's
 * live USD price (CoinGecko /simple/price through the proxy) and turns the
 * share into an exact token amount, rounded UP to the token's decimals so the
 * collector never receives less than the share at the quoted price.
 * Volatile tokens get a small buffer for price movement while the wallet signs.
 * A quote is valid for QUOTE_TTL_MS; the confirm screen refetches when it expires.
 *
 * All arithmetic is done with bigint on exact decimal strings (no float drift).
 */

export const QUOTE_TTL_MS = 60_000
/** Buffer on volatile tokens (SOL, cbBTC, whETH): 0.5%. Stablecoins: none. */
export const VOLATILE_BUFFER_BPS = 50
/** A CoinGecko price older than this is flagged as stale on the confirm screen. */
export const STALE_PRICE_MS = 5 * 60_000
/**
 * CoinGecko returns full-precision floats (precision=full). Orbit keeps 12 significant
 * digits: far finer than any market move, and short enough that the decimal string in
 * the memo parses back to exactly the same number, so the payer's quote and the
 * verifier's check always agree to the base unit.
 */
const PRICE_SIG_DIGITS = 12
/** Fixed-point scale used for price arithmetic. */
const PRICE_SCALE = 18

export interface Quote {
  token: string
  coingeckoId: string
  /** Dollar share being paid. */
  usd: number
  /** CoinGecko USD price per whole token used for this quote. */
  priceUsd: number
  decimals: number
  bufferBps: number
  /** Exact amount to send, in base units. */
  amountRaw: bigint
  /** Same amount as a decimal string in whole tokens, e.g. "0.10692513". */
  amount: string
  /** Dollar value of amountRaw at priceUsd (≥ usd). */
  valueUsd: number
  quotedAt: number
  expiresAt: number
  /** CoinGecko last_updated_at for the price, in ms, when known. */
  priceUpdatedAt: number | null
}

/** Exact decimal string for a non-negative finite number, without exponent notation. */
export function toDecimalString(n: number, maxDecimals = 12): string {
  if (!Number.isFinite(n) || n < 0) throw new Error('Invalid number')
  const s = n.toFixed(Math.min(maxDecimals, 20))
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
}

/** Canonical price string: 12 significant digits, no exponent ("61.1286796593", "0.00821000435711"). */
export function priceToString(price: number): string {
  if (!(price > 0) || !Number.isFinite(price)) throw new Error('No valid price for this token')
  const decimals = Math.min(PRICE_SCALE, Math.max(0, PRICE_SIG_DIGITS - 1 - Math.floor(Math.log10(price))))
  return toDecimalString(price, decimals)
}

/** The price as Orbit uses it everywhere (quote, memo, verification). */
export function canonicalPrice(price: number): number {
  return Number(priceToString(price))
}

/** Parse a non-negative decimal string into a bigint scaled by 10^scale (truncating extra digits). */
export function scaleDecimal(value: string, scale: number): bigint {
  if (!/^\d+(\.\d+)?$/.test(value)) throw new Error(`Invalid decimal: ${value}`)
  const [whole, frac = ''] = value.split('.')
  return BigInt(whole) * 10n ** BigInt(scale) + BigInt((frac + '0'.repeat(scale)).slice(0, scale) || '0')
}

/** Base units → decimal string ("12500000", 6 → "12.5"). */
export function formatUnits(raw: bigint, decimals: number): string {
  const neg = raw < 0n
  const v = neg ? -raw : raw
  const d = 10n ** BigInt(decimals)
  const whole = (v / d).toString()
  const frac = decimals ? (v % d).toString().padStart(decimals, '0').replace(/0+$/, '') : ''
  return `${neg ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`
}

function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b
}

/**
 * Base units of a token needed to cover `usd` at `priceUsd`, plus `bufferBps`,
 * rounded up to the smallest unit.
 */
export function amountForUsd(usd: number, priceUsd: number, decimals: number, bufferBps = 0): bigint {
  if (!(usd > 0)) throw new Error('Share must be more than $0')
  if (!(priceUsd > 0) || !Number.isFinite(priceUsd)) throw new Error('No valid price for this token')
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) throw new Error('Invalid decimals')
  if (!Number.isInteger(bufferBps) || bufferBps < 0 || bufferBps > 1000) throw new Error('Invalid buffer')
  const usdScaled = scaleDecimal(toDecimalString(usd, 6), 6) // micro-dollars
  const priceScaled = scaleDecimal(priceToString(priceUsd), PRICE_SCALE)
  if (priceScaled === 0n) throw new Error('No valid price for this token')
  // raw = usd * (1 + bps/1e4) / price * 10^decimals
  const num = usdScaled * BigInt(10_000 + bufferBps) * 10n ** BigInt(decimals) * 10n ** BigInt(PRICE_SCALE)
  const den = priceScaled * 10_000n * 1_000_000n
  return ceilDiv(num, den)
}

/** Dollar value of a base-unit amount at a price (float, for display and ledger). */
export function usdValueOf(amountRaw: bigint, decimals: number, priceUsd: number): number {
  return (Number(amountRaw) / 10 ** decimals) * priceUsd
}

export function makeQuote(args: {
  token: string
  coingeckoId: string
  usd: number
  priceUsd: number
  decimals: number
  stable: boolean
  now?: number
  ttlMs?: number
  priceUpdatedAt?: number | null
}): Quote {
  const now = args.now ?? Date.now()
  const bufferBps = args.stable ? 0 : VOLATILE_BUFFER_BPS
  const priceUsd = canonicalPrice(args.priceUsd)
  const amountRaw = amountForUsd(args.usd, priceUsd, args.decimals, bufferBps)
  return {
    token: args.token,
    coingeckoId: args.coingeckoId,
    usd: args.usd,
    priceUsd,
    decimals: args.decimals,
    bufferBps,
    amountRaw,
    amount: formatUnits(amountRaw, args.decimals),
    valueUsd: usdValueOf(amountRaw, args.decimals, priceUsd),
    quotedAt: now,
    expiresAt: now + (args.ttlMs ?? QUOTE_TTL_MS),
    priceUpdatedAt: args.priceUpdatedAt ?? null,
  }
}

export function isQuoteExpired(q: Pick<Quote, 'expiresAt'>, now = Date.now()): boolean {
  return now >= q.expiresAt
}

export function quoteSecondsLeft(q: Pick<Quote, 'expiresAt'>, now = Date.now()): number {
  return Math.max(0, Math.ceil((q.expiresAt - now) / 1000))
}

/** True when CoinGecko's own last_updated_at for the price is older than STALE_PRICE_MS. */
export function isPriceStale(q: Pick<Quote, 'priceUpdatedAt' | 'quotedAt'>, maxAgeMs = STALE_PRICE_MS): boolean {
  return q.priceUpdatedAt !== null && q.quotedAt - q.priceUpdatedAt > maxAgeMs
}

/** "1 SOL = $187.42" style label with sensible precision. */
export function priceLabel(symbol: string, priceUsd: number): string {
  const digits = priceUsd >= 1000 ? 2 : priceUsd >= 1 ? 4 : 6
  const n = priceUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: digits })
  return `1 ${symbol} = $${n}`
}
