/**
 * Circle pot ledger in US dollars. Each contribution is recorded at the dollar
 * value it was worth when paid (memo `usd`, verified on chain). The pot card
 * also shows what the collected tokens are worth now at live CoinGecko prices,
 * broken down by token and by member.
 */
import { CirclePayment } from '../chain/payments'
import { usdValueOf } from '../quote'
import { getPayToken, PayTokenSymbol } from '../tokens'
import { SimplePrice, usdPrice } from '../pricing'

export interface TokenLine {
  token: PayTokenSymbol
  /** Total sent in this token (base units). */
  amountRaw: bigint
  decimals: number
  /** Dollar value credited when paid. */
  usdAtPayment: number
  /** Dollar value now at the live CoinGecko price, or null when no price. */
  usdNow: number | null
}

export interface MemberLine {
  member: string
  usdAtPayment: number
  usdNow: number | null
  payments: CirclePayment[]
}

export interface PotSummary {
  /** Dollar value credited to the pot (sum of shares at payment time). */
  contributedUsd: number
  /** What the received tokens are worth now. Null if any token has no live price. */
  currentUsd: number | null
  /** Dollar value the round should reach when everyone has paid. */
  targetUsd: number
  byToken: TokenLine[]
  byMember: MemberLine[]
}

function round2(n: number) {
  return Math.round(n * 100) / 100
}

export function potSummary(payments: CirclePayment[], targetUsd: number, prices: SimplePrice | null): PotSummary {
  const tokens = new Map<PayTokenSymbol, TokenLine>()
  const members = new Map<string, MemberLine>()
  let contributed = 0
  let current: number | null = 0
  for (const p of payments) {
    const id = getPayToken(p.token)?.coingeckoId
    const live = prices && id ? usdPrice(prices, id) : null
    const now = live === null ? null : usdValueOf(p.amountRaw, p.decimals, live)
    contributed += p.usdValue
    current = current === null || now === null ? null : current + now

    const t = tokens.get(p.token) ?? {
      token: p.token,
      amountRaw: 0n,
      decimals: p.decimals,
      usdAtPayment: 0,
      usdNow: 0 as number | null,
    }
    t.amountRaw += p.amountRaw
    t.usdAtPayment += p.usdValue
    t.usdNow = t.usdNow === null || now === null ? null : t.usdNow + now
    tokens.set(p.token, t)

    const m = members.get(p.payer) ?? { member: p.payer, usdAtPayment: 0, usdNow: 0 as number | null, payments: [] }
    m.usdAtPayment += p.usdValue
    m.usdNow = m.usdNow === null || now === null ? null : m.usdNow + now
    m.payments.push(p)
    members.set(p.payer, m)
  }
  const fix = <T extends { usdAtPayment: number; usdNow: number | null }>(x: T): T => ({
    ...x,
    usdAtPayment: round2(x.usdAtPayment),
    usdNow: x.usdNow === null ? null : round2(x.usdNow),
  })
  return {
    contributedUsd: round2(contributed),
    currentUsd: current === null ? null : round2(current),
    targetUsd: round2(targetUsd),
    byToken: [...tokens.values()].map(fix).sort((a, b) => b.usdAtPayment - a.usdAtPayment),
    byMember: [...members.values()].map(fix),
  }
}

export type PriceCheck =
  | { status: 'ok'; refPrice: number; deviation: number }
  | { status: 'mismatch'; refPrice: number; deviation: number }
  | { status: 'unknown' }

/** Default tolerance between the payer's quoted price and CoinGecko's history at that time. */
export const PRICE_CHECK_TOLERANCE = 0.05

/**
 * Cross-checks the price a payer's quote used against CoinGecko's own price
 * history (/coins/{id}/market_chart → prices: [ms, usd][]). Uses the nearest
 * point within `maxGapMs`; anything further away is 'unknown'.
 */
export function checkQuotedPrice(
  priceUsed: number,
  atMs: number,
  series: [number, number][] | null | undefined,
  tolerance = PRICE_CHECK_TOLERANCE,
  maxGapMs = 2 * 3_600_000,
): PriceCheck {
  if (!series?.length || !(priceUsed > 0)) return { status: 'unknown' }
  let best: [number, number] | null = null
  for (const pt of series) {
    if (!best || Math.abs(pt[0] - atMs) < Math.abs(best[0] - atMs)) best = pt
  }
  if (!best || Math.abs(best[0] - atMs) > maxGapMs || !(best[1] > 0)) return { status: 'unknown' }
  const deviation = Math.abs(priceUsed - best[1]) / best[1]
  return { status: deviation <= tolerance ? 'ok' : 'mismatch', refPrice: best[1], deviation }
}
