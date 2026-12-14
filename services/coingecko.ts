import { SimplePrice } from '@/lib/pricing'
import { pickRows, priceTooOld, widenIds } from '@/lib/price-basket'

export interface MarketRow {
  id: string
  symbol: string
  name: string
  image?: string
  current_price: number | null
  price_change_percentage_24h: number | null
  market_cap_rank?: number | null
  last_updated?: string
  sparkline_in_7d?: { price: number[] }
}

export interface MarketChart {
  prices: [number, number][]
}

/**
 * CoinGecko client. Every call goes through the Teza8 proxy, which adds the
 * API key server-side. The app bundle never contains a key. Everything is in USD.
 */
export class CoinGeckoClient {
  constructor(private proxyUrl: string) {}

  /** The proxy's CoinGecko plan ('demo' or 'pro'), from /health. Paid plans allow faster refresh. */
  async plan(): Promise<string> {
    const base = this.proxyUrl.replace(/\/+$/, '')
    const res = await fetch(`${base}/health`, { headers: { accept: 'application/json' } })
    if (!res.ok) return 'demo'
    const body = (await res.json()) as { plan?: string }
    return String(body?.plan ?? 'demo').toLowerCase()
  }

  /** Raw GET through the proxy (for subclasses). */
  protected raw<T>(path: string, params: Record<string, string> = {}): Promise<T> {
    return this.get<T>(path, params)
  }

  /** `maxAgeS`: refuse a proxy copy older than this (x-teza8-age) or served STALE (quotes). */
  private async get<T>(path: string, params: Record<string, string> = {}, maxAgeS?: number): Promise<T> {
    const qs = new URLSearchParams(params).toString()
    const base = this.proxyUrl.replace(/\/+$/, '')
    const res = await fetch(`${base}/api/v3${path}${qs ? `?${qs}` : ''}`, { headers: { accept: 'application/json' } })
    if (
      res.ok &&
      maxAgeS !== undefined &&
      priceTooOld(res.headers?.get?.('x-teza8-cache'), res.headers?.get?.('x-teza8-age'), maxAgeS)
    ) {
      throw new Error('Live price is unavailable right now. Retrying shortly.')
    }
    if (!res.ok) {
      let msg = `Price service error ${res.status}`
      try {
        const body = await res.json()
        if (body?.error) msg = body.error
      } catch {}
      throw new Error(msg)
    }
    return (await res.json()) as T
  }

  /**
   * /simple/price in USD with 24h change and last_updated_at (one request for many ids).
   * Used for quotes at pay time, the pot's live value, Home, Wallet, Voice and the widget.
   * Asks for the shared PRICE_BASKET plus `ids`, so every screen shares one proxy cache entry.
   * `opts.maxAgeS` (quotes) refuses a cached copy older than that or a STALE one.
   */
  simplePrice(ids: string[], opts: { maxAgeS?: number } = {}): Promise<SimplePrice> {
    return this.get<SimplePrice>(
      '/simple/price',
      {
        ids: widenIds(ids).join(','),
        vs_currencies: 'usd',
        include_24hr_change: 'true',
        include_last_updated_at: 'true',
        precision: 'full',
      },
      opts.maxAgeS,
    )
  }

  /**
   * /simple/price in any vs_currencies (converter): ids x currencies in one call.
   * Returns e.g. { solana: { usd: 62.2, eur: 57.5, last_updated_at: 1796589670 } }.
   */
  simplePriceIn(ids: string[], vs: string[]): Promise<Record<string, Record<string, number>>> {
    return this.get('/simple/price', {
      ids: [...new Set(ids)].join(','),
      vs_currencies: [...new Set(vs.map((v) => v.toLowerCase()))].join(','),
      include_last_updated_at: 'true',
      precision: 'full',
    })
  }

  /** /simple/supported_vs_currencies: every currency CoinGecko quotes coins in (usd, eur, gbp, btc, xau, ...). */
  supportedVsCurrencies(): Promise<string[]> {
    return this.get<string[]>('/simple/supported_vs_currencies')
  }

  /** /simple/token_price/solana keyed by mint address (USD). */
  tokenPrices(mints: string[]): Promise<SimplePrice> {
    return this.get<SimplePrice>('/simple/token_price/solana', {
      contract_addresses: [...new Set(mints)].slice(0, 50).join(','),
      vs_currencies: 'usd',
      include_24hr_change: 'true',
    })
  }

  /**
   * /coins/markets with 7-day sparklines: the Prices watch view (BTC, ETH, LTC, SOL, SKR, stablecoins).
   * Asks for the shared PRICE_BASKET plus `ids` (one proxy cache entry for the strip, widget, Prices
   * view and wallet) and returns only the rows for `ids`.
   */
  async markets(ids: string[]): Promise<MarketRow[]> {
    const rows = await this.get<MarketRow[]>('/coins/markets', {
      vs_currency: 'usd',
      ids: widenIds(ids).join(','),
      sparkline: 'true',
      price_change_percentage: '24h',
    })
    return Array.isArray(rows) ? pickRows(rows, ids) : rows
  }

  /** /coins/{id}/market_chart: coin-page chart (1D/7D/1M/1Y), Wallet sparklines and quote cross-checks. */
  marketChart(id: string, days: number): Promise<MarketChart> {
    if (!/^[a-z0-9-]{1,80}$/.test(id)) return Promise.reject(new Error('Invalid coin id'))
    return this.get<MarketChart>(`/coins/${id}/market_chart`, { vs_currency: 'usd', days: String(days) })
  }

  /** /search to resolve a spoken token name or symbol to a CoinGecko id. */
  async resolveCoinId(symbolOrName: string): Promise<{ id: string; name: string; symbol: string } | null> {
    const res = await this.get<{
      coins: { id: string; name: string; symbol: string; market_cap_rank: number | null }[]
    }>('/search', { query: symbolOrName })
    const q = symbolOrName.toLowerCase()
    const exact = res.coins.filter((c) => c.symbol.toLowerCase() === q || c.name.toLowerCase() === q)
    const pool = exact.length ? exact : res.coins
    const best = [...pool].sort((a, b) => (a.market_cap_rank ?? 1e9) - (b.market_cap_rank ?? 1e9))[0]
    return best ? { id: best.id, name: best.name, symbol: best.symbol.toUpperCase() } : null
  }

  /** GeckoTerminal onchain price and 24h change for Solana mints (wallet long tail, token alerts). */
  async onchainQuotes(mints: string[]): Promise<Record<string, OnchainQuote>> {
    const res = await this.get<{
      data?: {
        attributes?: {
          token_prices?: Record<string, string>
          h24_price_change_percentage?: Record<string, string>
        }
      }
    }>(`/onchain/simple/networks/solana/token_price/${[...new Set(mints)].slice(0, 30).join(',')}`, {
      include_24hr_price_change: 'true',
    })
    const out: Record<string, OnchainQuote> = {}
    const changes = res.data?.attributes?.h24_price_change_percentage ?? {}
    for (const [k, v] of Object.entries(res.data?.attributes?.token_prices ?? {})) {
      const n = Number(v)
      const c = Number(changes[k])
      if (Number.isFinite(n)) out[k] = { usd: n, change24hPct: changes[k] != null && Number.isFinite(c) ? c : null }
    }
    return out
  }

  /** GeckoTerminal onchain price (USD) for long-tail Solana tokens CoinGecko does not list. */
  async onchainPrices(mints: string[]): Promise<Record<string, number>> {
    const res = await this.get<{ data?: { attributes?: { token_prices?: Record<string, string> } } }>(
      `/onchain/simple/networks/solana/token_price/${[...new Set(mints)].slice(0, 30).join(',')}`,
    )
    const out: Record<string, number> = {}
    for (const [k, v] of Object.entries(res.data?.attributes?.token_prices ?? {})) {
      const n = Number(v)
      if (Number.isFinite(n)) out[k] = n
    }
    return out
  }
}

/** Well-known symbols that do not need a /search round trip. */
export const SYMBOL_TO_ID: Record<string, string> = {
  SOL: 'solana',
  USDC: 'usd-coin',
  USDT: 'tether',
  SKR: 'seeker',
  BTC: 'bitcoin',
  ETH: 'ethereum',
  LTC: 'litecoin',
  CBBTC: 'coinbase-wrapped-btc',
  WHETH: 'ethereum-wormhole',
  BONK: 'bonk',
  JUP: 'jupiter-exchange-solana',
}

export interface OnchainQuote {
  usd: number
  change24hPct: number | null
}

export interface SearchCoin {
  id: string
  name: string
  symbol: string
  market_cap_rank: number | null
  thumb?: string
}

export interface TrendingCoin {
  id: string
  name: string
  symbol: string
  thumb?: string
  market_cap_rank: number | null
  priceUsd: number | null
  change24hPct: number | null
}

export interface CoinMarket extends MarketRow {
  market_cap?: number | null
  high_24h?: number | null
  low_24h?: number | null
  total_volume?: number | null
  price_change_percentage_7d_in_currency?: number | null
}

/** CoinGecko calls for Discover, coin pages, alerts and Scan before you buy (all through the proxy). */
export class CoinGeckoDiscovery extends CoinGeckoClient {
  /** /search: coins matching a name or symbol (Discover search, alerts). */
  async searchCoins(query: string): Promise<SearchCoin[]> {
    const res = await this.raw<{ coins?: SearchCoin[] }>('/search', { query: query.trim().slice(0, 60) })
    return (res.coins ?? []).slice(0, 15)
  }

  /** /search/trending: coins trending on CoinGecko in the last 24h. */
  async trending(): Promise<TrendingCoin[]> {
    const res = await this.raw<{ coins?: { item: any }[] }>('/search/trending')
    return (res.coins ?? []).map(({ item }) => ({
      id: item.id,
      name: item.name,
      symbol: String(item.symbol ?? '').toUpperCase(),
      thumb: item.thumb ?? item.small,
      market_cap_rank: item.market_cap_rank ?? null,
      priceUsd: typeof item.data?.price === 'number' ? item.data.price : null,
      change24hPct:
        typeof item.data?.price_change_percentage_24h?.usd === 'number'
          ? item.data.price_change_percentage_24h.usd
          : null,
    }))
  }

  /** /coins/markets?category=…: a category's top coins by market cap (Solana ecosystem movers). */
  categoryMarkets(category: string, perPage = 100): Promise<CoinMarket[]> {
    return this.raw<CoinMarket[]>('/coins/markets', {
      vs_currency: 'usd',
      category,
      order: 'market_cap_desc',
      per_page: String(perPage),
      page: '1',
      price_change_percentage: '24h',
    })
  }

  /** /coins/markets top 100 by market cap with 24h change (Ask: top gainers and losers today). */
  categoryMarketsTop(perPage = 100): Promise<CoinMarket[]> {
    return this.raw<CoinMarket[]>('/coins/markets', {
      vs_currency: 'usd',
      order: 'market_cap_desc',
      per_page: String(perPage),
      page: '1',
      price_change_percentage: '24h',
    })
  }

  /** /coins/markets for one coin: price, 24h high/low, market cap, rank, 7d change (coin page). */
  async coinMarket(id: string): Promise<CoinMarket | null> {
    if (!/^[a-z0-9-]{1,80}$/.test(id)) throw new Error('Invalid coin id')
    const rows = await this.raw<CoinMarket[]>('/coins/markets', {
      vs_currency: 'usd',
      ids: id,
      price_change_percentage: '24h,7d',
    })
    return rows[0] ?? null
  }

  /** /onchain/networks/solana/tokens/{addr}: price, FDV, market cap, liquidity, 24h volume. */
  onchainToken(address: string): Promise<unknown> {
    return this.raw(`/onchain/networks/solana/tokens/${address}`)
  }
  /** /onchain/networks/solana/tokens/{addr}/pools: top pools with age, volume and buys/sells. */
  onchainPools(address: string): Promise<unknown> {
    return this.raw(`/onchain/networks/solana/tokens/${address}/pools`, { page: '1' })
  }
  /** /onchain/networks/solana/tokens/{addr}/info: mint/freeze authority, GT score, holders. */
  onchainInfo(address: string): Promise<unknown> {
    return this.raw(`/onchain/networks/solana/tokens/${address}/info`)
  }
  /** /coins/markets?category=meme-token&order=volume_desc: the memecoins trading hardest on CoinGecko (Discover). */
  trendingMemecoins(perPage = 20): Promise<CoinMarket[]> {
    return this.raw<CoinMarket[]>('/coins/markets', {
      vs_currency: 'usd',
      category: 'meme-token',
      order: 'volume_desc',
      per_page: String(perPage),
      page: '1',
      price_change_percentage: '24h',
    })
  }
}
