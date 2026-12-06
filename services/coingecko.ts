import { SimplePrice } from '@/lib/pricing'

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
 * CoinGecko client. Every call goes through the Orbit proxy, which adds the
 * API key server-side. The app bundle never contains a key. Everything is in USD.
 */
export class CoinGeckoClient {
  constructor(private proxyUrl: string) {}

  private async get<T>(path: string, params: Record<string, string> = {}): Promise<T> {
    const qs = new URLSearchParams(params).toString()
    const base = this.proxyUrl.replace(/\/+$/, '')
    const res = await fetch(`${base}/api/v3${path}${qs ? `?${qs}` : ''}`, { headers: { accept: 'application/json' } })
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
   */
  simplePrice(ids: string[]): Promise<SimplePrice> {
    return this.get<SimplePrice>('/simple/price', {
      ids: [...new Set(ids)].join(','),
      vs_currencies: 'usd',
      include_24hr_change: 'true',
      include_last_updated_at: 'true',
      precision: 'full',
    })
  }

  /** /simple/token_price/solana keyed by mint address (USD). */
  tokenPrices(mints: string[]): Promise<SimplePrice> {
    return this.get<SimplePrice>('/simple/token_price/solana', {
      contract_addresses: [...new Set(mints)].slice(0, 50).join(','),
      vs_currencies: 'usd',
    })
  }

  /** /coins/markets with 7-day sparklines: the Prices watch view (BTC, ETH, LTC, SOL, SKR, stablecoins). */
  markets(ids: string[]): Promise<MarketRow[]> {
    return this.get<MarketRow[]>('/coins/markets', {
      vs_currency: 'usd',
      ids: [...new Set(ids)].join(','),
      sparkline: 'true',
      price_change_percentage: '24h',
    })
  }

  /** /coins/{id}/market_chart: 7-day sparkline per held token (Wallet) and price history for quote cross-checks. */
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
