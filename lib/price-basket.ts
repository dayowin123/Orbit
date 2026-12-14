/**
 * One shared basket of coins for CoinGecko price calls (pure, unit-tested).
 *
 * Home, the markets strip, the wallet, quotes, alerts, nudges and the widget each ask for a slightly
 * different list of coins. Through the proxy every different list is a different cache entry, so
 * each one costs its own CoinGecko call. Asking for the same basket (the coins Teza8 shows anywhere)
 * makes all of them one cache entry: one CoinGecko call per proxy TTL instead of one per screen.
 * Callers still get exactly the coins they asked for (extra /coins/markets rows are dropped).
 */

/** Every coin Teza8 shows by default: strip, widget, payable tokens, Prices view, nudges, known mints. */
export const PRICE_BASKET = [
  'bitcoin',
  'bonk',
  'coinbase-wrapped-btc',
  'ethereum',
  'ethereum-wormhole',
  'jupiter-exchange-solana',
  'litecoin',
  'seeker',
  'solana',
  'tether',
  'usd-coin',
] as const

/** CoinGecko allows (and the proxy forwards) at most this many ids per call. */
export const MAX_IDS = 50

/**
 * The ids to ask CoinGecko for: the basket plus whatever else was asked, sorted, so that every
 * request inside the basket is byte-for-byte the same URL. Falls back to just the asked ids when
 * the union would be too long.
 */
export function widenIds(ids: readonly string[]): string[] {
  const asked = [...new Set(ids.filter(Boolean).map((id) => id.toLowerCase()))]
  const union = [...new Set([...PRICE_BASKET, ...asked])].sort()
  return union.length <= MAX_IDS ? union : asked.sort()
}

/** Keeps only the rows that were asked for, in the order CoinGecko returned them. */
export function pickRows<T extends { id: string }>(rows: readonly T[], ids: readonly string[]): T[] {
  const want = new Set(ids.map((id) => id.toLowerCase()))
  return rows.filter((r) => want.has(r.id))
}

/**
 * A Circle quote is valid for 60 s. The proxy caches /simple/price for up to 60 s and, when
 * CoinGecko is out, serves the last good copy marked STALE. A quote refuses anything older than
 * this (x-teza8-age, seconds) so it is never priced from an old copy.
 */
export const QUOTE_MAX_PRICE_AGE_S = 90

/** True when a proxy answer is too old to price a quote with. Old proxies send no headers: allowed. */
export function priceTooOld(
  cacheHeader: string | null | undefined,
  ageHeader: string | null | undefined,
  maxAgeS: number,
) {
  if (cacheHeader === 'STALE') return true
  const age = Number(ageHeader)
  return ageHeader != null && ageHeader !== '' && Number.isFinite(age) && age > maxAgeS
}

/** After a failed quote, wait this long before the automatic refresh tries again (no tight retry loop). */
export const QUOTE_ERROR_RETRY_MS = 15_000

/** Whether an expired quote should refetch now. */
export function shouldAutoRefreshQuote(o: {
  expired: boolean
  fetching: boolean
  errorAt: number
  hasError: boolean
  now: number
}): boolean {
  if (!o.expired || o.fetching) return false
  return !o.hasError || o.now - o.errorAt >= QUOTE_ERROR_RETRY_MS
}
