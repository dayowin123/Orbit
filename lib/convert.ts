/**
 * Converter maths: any CoinGecko coin or supported currency to any other, from one
 * /simple/price response. Pure, unit-tested.
 *
 * A side is either a coin (CoinGecko id) or a currency code from /simple/supported_vs_currencies
 * (usd, eur, gbp, jpy, btc, eth, xau, ...). Coins are priced in every currency on the screen with a
 * single call: ids = the coins, vs_currencies = the currencies (plus usd). Currency-to-currency uses a
 * bridge coin (bitcoin) because CoinGecko only quotes coins against currencies.
 */

export type ConvertSide = { kind: 'coin'; id: string; symbol: string; name: string } | { kind: 'fiat'; code: string }

export type PriceTable = Record<string, Record<string, number | undefined> | undefined>

export const BRIDGE_COIN = 'bitcoin'

export const sideKey = (s: ConvertSide) => (s.kind === 'coin' ? `coin:${s.id}` : `fiat:${s.code}`)
export const sideLabel = (s: ConvertSide) => (s.kind === 'coin' ? s.symbol.toUpperCase() : s.code.toUpperCase())

/** The ids and vs_currencies to request for a pair. */
export function priceRequest(from: ConvertSide, to: ConvertSide): { ids: string[]; vs: string[] } {
  const ids = new Set<string>()
  const vs = new Set<string>(['usd'])
  for (const s of [from, to]) {
    if (s.kind === 'coin') ids.add(s.id)
    else vs.add(s.code.toLowerCase())
  }
  if (!ids.size) ids.add(BRIDGE_COIN)
  return { ids: [...ids].sort(), vs: [...vs].sort() }
}

/** Value of one unit of `side` expressed in currency `vs`, or null if the table lacks it. */
function unitIn(side: ConvertSide, vs: string, table: PriceTable, bridge: string): number | null {
  if (side.kind === 'coin') {
    const p = table[side.id]?.[vs]
    return typeof p === 'number' && p > 0 ? p : null
  }
  const code = side.code.toLowerCase()
  if (code === vs) return 1
  const a = table[bridge]?.[vs]
  const b = table[bridge]?.[code]
  return typeof a === 'number' && typeof b === 'number' && a > 0 && b > 0 ? a / b : null
}

/** Rate: how many `to` one `from` buys. */
export function rate(from: ConvertSide, to: ConvertSide, table: PriceTable): number | null {
  if (sideKey(from) === sideKey(to)) return 1
  const bridge = from.kind === 'coin' ? from.id : to.kind === 'coin' ? to.id : BRIDGE_COIN
  // Express both in a common currency: the "to" currency if it is one, else usd.
  const vs = to.kind === 'fiat' ? to.code.toLowerCase() : from.kind === 'fiat' ? from.code.toLowerCase() : 'usd'
  const f = unitIn(from, vs, table, bridge)
  const t = unitIn(to, vs, table, bridge)
  return f !== null && t !== null ? f / t : null
}

export function convert(amount: number, from: ConvertSide, to: ConvertSide, table: PriceTable): number | null {
  if (!Number.isFinite(amount) || amount < 0) return null
  const r = rate(from, to, table)
  return r === null ? null : amount * r
}

/** Parses a typed amount ("1,000.5", "0,25" with a decimal comma). */
export function parseAmount(text: string): number | null {
  const t = text.trim().replace(/\s/g, '')
  if (!t) return null
  const normalised = /^\d+,\d+$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, '')
  const n = Number(normalised)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** Sensible precision: more decimals for small values, never scientific notation. */
export function formatConverted(n: number | null): string {
  if (n === null) return '—'
  if (n === 0) return '0'
  const abs = Math.abs(n)
  const max = abs >= 1000 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 6 : 10
  return n.toLocaleString('en-US', { maximumFractionDigits: max, minimumFractionDigits: 0 })
}

/** Currency codes shown first in the picker; the full list comes from CoinGecko. */
export const POPULAR_CURRENCIES = ['usd', 'eur', 'gbp', 'jpy', 'cad', 'aud', 'chf', 'inr', 'brl', 'krw', 'btc', 'eth']
