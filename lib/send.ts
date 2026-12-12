/**
 * Pure helpers for the Send and Receive sheets: reading a recipient (plain address or solana: URI),
 * checking amounts in exact base units, the SOL fee reserve, and amount text formatting.
 */
import { isValidAddress } from './address'

/** SOL left in the wallet when sending SOL (network fee plus rent headroom). */
export const SOL_SEND_RESERVE = 0.001
export const SOL_SEND_RESERVE_LAMPORTS = 1_000_000n
export const SOL_DECIMALS = 9
/** Typical cost of one transfer on Solana, shown under the form. */
export const NETWORK_FEE_USD = 0.0003

export const solscanTxUrl = (signature: string) => `https://solscan.io/tx/${signature}`
export const solscanAccountUrl = (address: string) => `https://solscan.io/account/${address}`

export interface ParsedRecipient {
  address: string
  /** Amount from a solana: payment link, in whole tokens. */
  amount?: number
  /** SPL mint from a solana: payment link (`spl-token=`). */
  splToken?: string
  label?: string
}

/** Reads a scanned or pasted recipient: a base58 address or a `solana:<address>?amount=…` link. */
export function parseRecipient(input: string | null | undefined): ParsedRecipient | null {
  if (typeof input !== 'string') return null
  let s = input.trim()
  if (!s) return null
  let query = ''
  const uri = /^solana:/i.test(s)
  if (uri) {
    s = s.slice('solana:'.length)
    if (s.startsWith('//')) s = s.slice(2)
    const q = s.indexOf('?')
    if (q >= 0) {
      query = s.slice(q + 1)
      s = s.slice(0, q)
    }
    try {
      s = decodeURIComponent(s)
    } catch {
      return null
    }
    s = s.replace(/\/+$/, '')
  }
  if (!isValidAddress(s)) return null
  const out: ParsedRecipient = { address: s }
  if (query) {
    for (const part of query.split('&')) {
      const [k, v = ''] = part.split('=')
      let val = v
      try {
        val = decodeURIComponent(v.replace(/\+/g, ' '))
      } catch {}
      if (k === 'amount' && /^\d+(\.\d+)?$/.test(val) && Number(val) > 0) out.amount = Number(val)
      else if (k === 'spl-token' && isValidAddress(val)) out.splToken = val
      else if (k === 'label' && val) out.label = val
    }
  }
  return out
}

export type Check = { ok: true; warning?: string } | { ok: false; error: string }

/** Recipient check: valid Solana address; sending to your own wallet is allowed but flagged. */
export function checkRecipient(address: string, me: string | null | undefined): Check {
  const a = address.trim()
  if (!a) return { ok: false, error: 'Add who you are sending to' }
  if (!isValidAddress(a)) return { ok: false, error: 'That is not a Solana address' }
  if (me && a === me) return { ok: true, warning: 'This is your own wallet' }
  return { ok: true }
}

/** Cleans typed amount text: digits and one point (comma accepted), at most `maxDecimals` after it. */
export function sanitizeAmountInput(text: string, maxDecimals: number): string {
  let s = text.replace(/,/g, '.').replace(/[^\d.]/g, '')
  const dot = s.indexOf('.')
  if (dot >= 0) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '')
  if (s.startsWith('.')) s = `0${s}`
  s = s.replace(/^0+(?=\d)/, '')
  if (dot >= 0 && maxDecimals >= 0) {
    const [w, f = ''] = s.split('.')
    s = maxDecimals === 0 ? w : `${w}.${f.slice(0, maxDecimals)}`
  }
  return s
}

/** Exact base units of a decimal string ("1.5", 6 → 1500000n). Extra decimals are cut, not rounded. */
export function decimalToBaseUnits(text: string, decimals: number): bigint | null {
  const s = text.trim()
  if (!/^\d*(\.\d*)?$/.test(s) || s === '' || s === '.') return null
  const [w = '0', f = ''] = s.split('.')
  const frac = (f + '0'.repeat(decimals)).slice(0, decimals)
  return BigInt(w || '0') * 10n ** BigInt(decimals) + BigInt(frac || '0')
}

/** Base units back to a plain decimal string with no trailing zeros (1500000n, 6 → "1.5"). */
export function baseUnitsToDecimal(raw: bigint, decimals: number): string {
  const neg = raw < 0n
  const v = neg ? -raw : raw
  const d = 10n ** BigInt(decimals)
  const whole = (v / d).toString()
  const frac = decimals ? (v % d).toString().padStart(decimals, '0').replace(/0+$/, '') : ''
  return `${neg ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`
}

/** A number as plain decimal text (no exponent), cut (not rounded) to `decimals` places, no trailing zeros. */
export function numberToDecimal(n: number, decimals: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0'
  const places = Math.min(decimals, 12)
  const factor = 10 ** places
  const cut = Math.floor(n * factor + 1e-7) / factor
  return cut.toFixed(places).replace(/\.?0+$/, '') || '0'
}

/** Most you can send: the whole token balance, or for SOL the balance minus the 0.001 SOL reserve. */
export function maxSendableRaw(balanceRaw: bigint, isSol: boolean): bigint {
  if (!isSol) return balanceRaw > 0n ? balanceRaw : 0n
  const left = balanceRaw - SOL_SEND_RESERVE_LAMPORTS
  return left > 0n ? left : 0n
}

/** Amount check in base units. */
export function checkAmount(amountRaw: bigint | null, balanceRaw: bigint, isSol: boolean): Check {
  if (amountRaw === null || amountRaw <= 0n) return { ok: false, error: 'Enter an amount' }
  if (amountRaw > balanceRaw) return { ok: false, error: 'More than your balance' }
  if (isSol && amountRaw > maxSendableRaw(balanceRaw, true))
    return { ok: false, error: `Leave ${SOL_SEND_RESERVE} SOL for network fees` }
  return { ok: true }
}

/** Converts the amount text when the USD/coin toggle flips. */
export function convertAmountText(
  text: string,
  from: 'coin' | 'usd',
  priceUsd: number | null,
  coinDecimals: number,
): string {
  const n = Number(text)
  if (!text || !Number.isFinite(n) || n <= 0 || !priceUsd || priceUsd <= 0) return ''
  return from === 'coin' ? numberToDecimal(n * priceUsd, 2) : numberToDecimal(n / priceUsd, coinDecimals)
}

/** Coin amount in base units from what was typed, in either unit. */
export function typedToBaseUnits(
  text: string,
  unit: 'coin' | 'usd',
  priceUsd: number | null,
  decimals: number,
): bigint | null {
  if (unit === 'coin') return decimalToBaseUnits(text, decimals)
  const usd = Number(text)
  if (!text || !Number.isFinite(usd) || !priceUsd || priceUsd <= 0) return null
  return decimalToBaseUnits(numberToDecimal(usd / priceUsd, decimals), decimals)
}

/** Short coin balance for tiles: "0", "0.0057", "0.7213", "12.5", "1,204.33". */
export function formatCoinBalance(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '0'
  if (amount >= 1000) return amount.toLocaleString('en-US', { maximumFractionDigits: 2 })
  if (amount >= 1) return amount.toLocaleString('en-US', { maximumFractionDigits: 4 })
  if (amount >= 0.0001) return amount.toLocaleString('en-US', { maximumFractionDigits: 4 })
  return amount.toLocaleString('en-US', { maximumSignificantDigits: 2, maximumFractionDigits: 12 })
}

/** Dollar text under the typed amount: "$0.23", "$1,204.50", "<$0.01". */
export function formatUsdShort(usd: number | null): string {
  if (usd === null || !Number.isFinite(usd) || usd <= 0) return '$0.00'
  if (usd < 0.01) return '<$0.01'
  return `$${usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export interface SendableCoin {
  /** 'SOL' for native SOL, else the SPL mint. */
  mint: string
  symbol: string
  amount: number
  balanceRaw: bigint
  decimals: number
  coinId: string | null
  priceUsd: number | null
}

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

/**
 * Coins the Send sheet offers: SOL and USDC always (even at zero), then every other held SPL
 * token with a balance, largest dollar value first. Tokens without known decimals are left out.
 */
export function sendableCoins(
  holdings: {
    mint: string
    symbol: string
    amount: number
    amountRaw?: string
    decimals?: number
    coinId: string | null
    priceUsd: number | null
    valueUsd: number | null
  }[],
): SendableCoin[] {
  const toCoin = (h: (typeof holdings)[number]): SendableCoin | null => {
    const decimals = h.decimals ?? (h.mint === 'SOL' ? SOL_DECIMALS : undefined)
    if (decimals === undefined) return null
    let raw: bigint | null = null
    if (h.amountRaw && /^\d+$/.test(h.amountRaw)) raw = BigInt(h.amountRaw)
    else raw = decimalToBaseUnits(numberToDecimal(h.amount, decimals), decimals)
    return {
      mint: h.mint,
      symbol: h.symbol,
      amount: h.amount,
      balanceRaw: raw ?? 0n,
      decimals,
      coinId: h.coinId,
      priceUsd: h.priceUsd,
    }
  }
  const sol = holdings.find((h) => h.mint === 'SOL')
  const usdc = holdings.find((h) => h.mint === USDC_MINT)
  const out: SendableCoin[] = [
    (sol && toCoin(sol)) || {
      mint: 'SOL',
      symbol: 'SOL',
      amount: 0,
      balanceRaw: 0n,
      decimals: SOL_DECIMALS,
      coinId: 'solana',
      priceUsd: null,
    },
    (usdc && toCoin(usdc)) || {
      mint: USDC_MINT,
      symbol: 'USDC',
      amount: 0,
      balanceRaw: 0n,
      decimals: 6,
      coinId: 'usd-coin',
      priceUsd: 1,
    },
  ]
  const rest = holdings
    .filter((h) => h.mint !== 'SOL' && h.mint !== USDC_MINT && h.amount > 0)
    .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))
  for (const h of rest) {
    const c = toCoin(h)
    if (c && c.balanceRaw > 0n) out.push(c)
  }
  return out
}

/** Recent Circle members to offer as quick picks: everyone but you, newest Circle first, no repeats. */
export function recentMembers(circles: { members: string[] }[], me: string | null, limit = 8): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (let i = circles.length - 1; i >= 0; i--) {
    for (const m of circles[i].members) {
      if (m === me || seen.has(m)) continue
      seen.add(m)
      out.push(m)
      if (out.length >= limit) return out
    }
  }
  return out
}
