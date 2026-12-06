/**
 * Parsers and a plain-language risk summary for CoinGecko onchain (GeckoTerminal) data:
 *   /onchain/networks/solana/tokens/{addr}          price, FDV, market cap, liquidity, 24h volume
 *   /onchain/networks/solana/tokens/{addr}/pools    pools: liquidity, age, volume, buys/sells
 *   /onchain/networks/solana/tokens/{addr}/info     mint/freeze authority, GT score, holders (Beta)
 *   /onchain/networks/solana/trending_pools         Discover
 * Fields a plan does not return come back as null and the screen hides them.
 */

export interface OnchainToken {
  address: string
  name: string
  symbol: string
  imageUrl: string | null
  coingeckoId: string | null
  priceUsd: number | null
  fdvUsd: number | null
  marketCapUsd: number | null
  liquidityUsd: number | null
  volume24hUsd: number | null
}

export interface OnchainPool {
  address: string
  name: string
  dex: string | null
  priceUsd: number | null
  liquidityUsd: number | null
  volume24hUsd: number | null
  change24hPct: number | null
  createdAt: string | null
  buys24h: number | null
  sells24h: number | null
  buyers24h: number | null
  sellers24h: number | null
  baseTokenAddress: string | null
}

export interface TokenSafetyInfo {
  mintAuthority: string | null
  freezeAuthority: string | null
  gtScore: number | null
  gtVerified: boolean | null
  holders: number | null
  top10Pct: number | null
  isHoneypot: string | null
  developerHoldingPct: number | null
  description: string | null
  websites: string[]
  twitter: string | null
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const attrsOf = (json: any) => json?.data?.attributes ?? {}
const idTail = (id: unknown): string | null =>
  typeof id === 'string' && id.includes('_') ? id.split('_').slice(1).join('_') : str(id)

export function parseOnchainToken(json: unknown): OnchainToken | null {
  const a = attrsOf(json)
  if (!a.address) return null
  return {
    address: a.address,
    name: a.name ?? 'Unknown token',
    symbol: a.symbol ?? '?',
    imageUrl: str(a.image_url) && a.image_url !== 'missing.png' ? a.image_url : null,
    coingeckoId: str(a.coingecko_coin_id),
    priceUsd: num(a.price_usd),
    fdvUsd: num(a.fdv_usd),
    marketCapUsd: num(a.market_cap_usd),
    liquidityUsd: num(a.total_reserve_in_usd),
    volume24hUsd: num(a.volume_usd?.h24),
  }
}

function parsePool(p: any): OnchainPool {
  const a = p?.attributes ?? {}
  const tx = a.transactions?.h24 ?? {}
  return {
    address: a.address ?? idTail(p?.id) ?? '',
    name: a.name ?? 'Pool',
    dex: idTail(p?.relationships?.dex?.data?.id) ?? str(p?.relationships?.dex?.data?.id),
    priceUsd: num(a.base_token_price_usd),
    liquidityUsd: num(a.reserve_in_usd),
    volume24hUsd: num(a.volume_usd?.h24),
    change24hPct: num(a.price_change_percentage?.h24),
    createdAt: str(a.pool_created_at),
    buys24h: num(tx.buys),
    sells24h: num(tx.sells),
    buyers24h: num(tx.buyers),
    sellers24h: num(tx.sellers),
    baseTokenAddress: idTail(p?.relationships?.base_token?.data?.id),
  }
}

export function parsePools(json: unknown): OnchainPool[] {
  const list = (json as any)?.data
  return Array.isArray(list) ? list.map(parsePool) : []
}

export function parseTokenInfo(json: unknown): TokenSafetyInfo | null {
  const a = attrsOf(json)
  if (!a.address) return null
  return {
    mintAuthority: str(a.mint_authority),
    freezeAuthority: str(a.freeze_authority),
    gtScore: num(a.gt_score),
    gtVerified: typeof a.gt_verified === 'boolean' ? a.gt_verified : null,
    holders: num(a.holders?.count),
    top10Pct: num(a.holders?.distribution_percentage?.top_10),
    isHoneypot: a.is_honeypot === true ? 'yes' : a.is_honeypot === false ? 'no' : str(a.is_honeypot),
    developerHoldingPct: num(a.developer_holding_percentage),
    description: str(a.description),
    websites: Array.isArray(a.websites) ? a.websites.filter((w: unknown) => typeof w === 'string').slice(0, 3) : [],
    twitter: str(a.twitter_handle),
  }
}

/** "3 days", "5 months": how long ago a pool was created. */
export function ageText(iso: string | null, now = Date.now()): string | null {
  if (!iso) return null
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return null
  const days = Math.max(0, (now - t) / 86_400_000)
  if (days < 1) return `${Math.max(1, Math.round(days * 24))} hours`
  if (days < 60) return `${Math.round(days)} days`
  if (days < 730) return `${Math.round(days / 30)} months`
  return `${Math.round(days / 365)} years`
}

export type RiskLevel = 'lower' | 'medium' | 'high' | 'unknown'

export interface RiskSummary {
  level: RiskLevel
  /** Plain-language findings, worst first. */
  notes: string[]
}

const authorityActive = (v: string | null) =>
  v !== null && !['no', 'none', 'null', 'false', 'renounced'].includes(v.toLowerCase())

/**
 * A simple, explainable checklist (not advice): who can mint or freeze, liquidity, pool age,
 * trading activity, holder concentration and GeckoTerminal's GT Score. Unknown fields are skipped.
 */
export function summarizeRisk(
  token: OnchainToken | null,
  info: TokenSafetyInfo | null,
  pools: OnchainPool[],
  now = Date.now(),
): RiskSummary {
  const red: string[] = []
  const amber: string[] = []
  const good: string[] = []
  if (!token && !info && !pools.length)
    return { level: 'unknown', notes: ['CoinGecko has no onchain data for this address.'] }

  if (info) {
    if (info.isHoneypot === 'yes') red.push('Flagged as a possible honeypot (you may not be able to sell).')
    if (authorityActive(info.mintAuthority)) red.push('The creator can still mint more tokens (mint authority is on).')
    else if (info.mintAuthority) good.push('No one can mint more (mint authority is off).')
    if (authorityActive(info.freezeAuthority))
      red.push("The creator can freeze holders' tokens (freeze authority is on).")
    else if (info.freezeAuthority) good.push('No one can freeze your tokens (freeze authority is off).')
    if (info.top10Pct !== null) {
      if (info.top10Pct >= 60) red.push(`The top 10 holders own ${info.top10Pct.toFixed(0)}% of the supply.`)
      else if (info.top10Pct >= 35) amber.push(`The top 10 holders own ${info.top10Pct.toFixed(0)}% of the supply.`)
      else good.push(`Supply is spread out: top 10 holders own ${info.top10Pct.toFixed(0)}%.`)
    }
    if (info.gtScore !== null) {
      const s = Math.round(info.gtScore)
      if (s < 30) red.push(`Low GeckoTerminal GT Score (${s}/100).`)
      else if (s < 60) amber.push(`Middling GeckoTerminal GT Score (${s}/100).`)
      else good.push(`Good GeckoTerminal GT Score (${s}/100).`)
    }
    if (info.gtVerified) good.push('Verified on GeckoTerminal.')
  }

  const liq = token?.liquidityUsd ?? pools.reduce((s, p) => s + (p.liquidityUsd ?? 0), 0)
  if (liq !== null && (token || pools.length)) {
    if (liq < 10_000)
      red.push(`Very little liquidity ($${Math.round(liq).toLocaleString('en-US')}): big trades move the price a lot.`)
    else if (liq < 100_000) amber.push(`Thin liquidity ($${Math.round(liq).toLocaleString('en-US')}).`)
    else good.push(`Healthy liquidity ($${Math.round(liq).toLocaleString('en-US')}).`)
  }

  const oldest = pools
    .map((p) => (p.createdAt ? Date.parse(p.createdAt) : NaN))
    .filter(Number.isFinite)
    .sort((a, b) => a - b)[0]
  if (oldest !== undefined) {
    const days = (now - oldest) / 86_400_000
    const age = ageText(new Date(oldest).toISOString(), now)
    if (days < 2) red.push(`Brand new: the oldest pool is only ${age} old.`)
    else if (days < 14) amber.push(`New token: the oldest pool is ${age} old.`)
    else good.push(`Trading for ${age}.`)
  }

  const top = pools[0]
  if (top && top.buys24h !== null && top.sells24h !== null) {
    const total = top.buys24h + top.sells24h
    if (total < 20) amber.push(`Very few trades in the last 24h (${total}).`)
    else if (top.sells24h === 0) red.push('Lots of buys but no sells in 24h, which can mean selling is blocked.')
  }

  const level: RiskLevel = red.length ? 'high' : amber.length ? 'medium' : good.length ? 'lower' : 'unknown'
  return { level, notes: [...red, ...amber, ...good] }
}

/** True for a string that could be a Solana address (base58, 32 to 44 chars). */
export function looksLikeMint(s: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim())
}

/** Pulls a mint out of a QR payload: a bare address, solana:<addr>?..., or a URL ending in one. */
export function extractMint(raw: string): string | null {
  const t = raw.trim()
  if (looksLikeMint(t)) return t
  const m = /^solana:([1-9A-HJ-NP-Za-km-z]{32,44})/i.exec(t) ?? /([1-9A-HJ-NP-Za-km-z]{32,44})(?:[/?#]|$)/.exec(t)
  return m ? m[1] : null
}
