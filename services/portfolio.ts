import { CoinGeckoClient, OnchainQuote } from './coingecko'
import { getConnection, getHoldings } from './solana'
import { KNOWN_MINT_IDS, SKR_COINGECKO_ID } from '@/lib/config'
import { portfolioChange24h, portfolioUsd, SimplePrice, usd24hChange, usdPrice } from '@/lib/pricing'
import { coingeckoIdsFor } from '@/lib/tokens'

export interface PricedHolding {
  mint: string | 'SOL'
  symbol: string
  amount: number
  /** Exact balance in base units (lamports for SOL), when known. */
  amountRaw?: string
  /** Token decimals (9 for SOL), when known. */
  decimals?: number
  coinId: string | null
  /** USD price per token. */
  priceUsd: number | null
  valueUsd: number | null
  /** CoinGecko 24h % change (GeckoTerminal for onchain-priced tokens). */
  change24hPct: number | null
  source: 'coingecko' | 'geckoterminal' | null
}

export interface Portfolio {
  holdings: PricedHolding[]
  totalUsd: number
  /** Wallet value change over 24h, from CoinGecko 24h changes. */
  change24hUsd: number
  change24hPct: number | null
  prices: SimplePrice
  usedOnchain: boolean
}

/**
 * Wallet value in USD: SOL + SPL tokens. Known mints (the payable-token registry plus
 * SKR, JUP, BONK) are priced by CoinGecko id with one /simple/price call; other mints on
 * mainnet via /simple/token_price/solana, then GeckoTerminal onchain prices for the long tail.
 */
export async function loadPortfolio(owner: string, proxyUrl: string): Promise<Portfolio> {
  const cg = new CoinGeckoClient(proxyUrl)
  const { sol, tokens } = await getHoldings(getConnection(), owner)
  const nonzero = tokens.filter((t) => t.amount > 0 && t.decimals > 0)
  const ids = [
    ...coingeckoIdsFor(),
    SKR_COINGECKO_ID,
    ...nonzero.map((t) => KNOWN_MINT_IDS[t.mint]?.id).filter(Boolean),
  ] as string[]
  const prices: SimplePrice = await cg.simplePrice(ids).catch(() => ({}))
  const onchainMints = new Set<string>()

  const unknown = nonzero.filter((t) => !KNOWN_MINT_IDS[t.mint]).map((t) => t.mint)
  if (unknown.length) {
    const byMint = await cg.tokenPrices(unknown).catch(() => ({}) as SimplePrice)
    for (const [mint, row] of Object.entries(byMint)) prices[`mint:${mint}`] = row as any
    const missing = unknown.filter((m) => !prices[`mint:${m}`] && !prices[`mint:${m.toLowerCase()}`])
    if (missing.length) {
      const onchain = await cg.onchainQuotes(missing).catch(() => ({}) as Record<string, OnchainQuote>)
      for (const [mint, q] of Object.entries(onchain)) {
        prices[`mint:${mint}`] =
          q.change24hPct !== null ? { usd: q.usd, usd_24h_change: q.change24hPct } : { usd: q.usd }
        onchainMints.add(mint)
      }
    }
  }

  const holdings: PricedHolding[] = [
    {
      mint: 'SOL',
      symbol: 'SOL',
      amount: sol,
      amountRaw: String(Math.round(sol * 1e9)),
      decimals: 9,
      coinId: 'solana',
      priceUsd: usdPrice(prices, 'solana'),
      valueUsd: null,
      change24hPct: usd24hChange(prices, 'solana'),
      source: 'coingecko',
    },
  ]
  for (const t of nonzero) {
    const known = KNOWN_MINT_IDS[t.mint]
    const coinId = known ? known.id : `mint:${t.mint}`
    const p = coinId ? usdPrice(prices, coinId) : null
    holdings.push({
      mint: t.mint,
      symbol: known?.symbol ?? `${t.mint.slice(0, 4)}…`,
      amount: t.amount,
      amountRaw: t.amountRaw,
      decimals: t.decimals,
      coinId,
      priceUsd: p,
      valueUsd: null,
      change24hPct: coinId ? usd24hChange(prices, coinId) : null,
      source: p !== null ? (onchainMints.has(t.mint) ? 'geckoterminal' : 'coingecko') : null,
    })
  }
  for (const h of holdings) h.valueUsd = h.priceUsd !== null && h.coinId ? h.priceUsd * h.amount : null
  const totalUsd = portfolioUsd(
    prices,
    holdings.map((h) => ({ coinId: h.coinId, amount: h.amount })),
  )
  const change = portfolioChange24h(holdings)
  return {
    holdings,
    totalUsd,
    change24hUsd: change.changeUsd,
    change24hPct: change.changePct,
    prices,
    usedOnchain: onchainMints.size > 0,
  }
}
