import type { QueryClient } from '@tanstack/react-query'
import { analyzeMarket, Outlook, OutlookRequest } from '@/lib/outlook'
import { CoinGeckoClient } from './coingecko'

/** 30 days of hourly prices: enough for SMA 25, RSI 14 and the 24h / 7d / 30d changes. */
export const OUTLOOK_DAYS = 30

/**
 * Teza8's own market view for the coins in an outlook question. Uses the same cached
 * /coins/{id}/market_chart?days=30 query the app already keeps (key ['chart', proxy, id, 30],
 * 10 min fresh), so at most one extra CoinGecko call per coin per 10 minutes (and the proxy caches too).
 * Never throws: coins it cannot analyse are left out.
 */
export async function loadOutlooks(qc: QueryClient, proxyUrl: string, req: OutlookRequest): Promise<Outlook[]> {
  const cg = new CoinGeckoClient(proxyUrl)
  const coins = [...req.coins]
  for (const t of req.unknownTickers) {
    const found = await cg.resolveCoinId(t).catch(() => null)
    if (found && !coins.some((c) => c.id === found.id)) coins.push({ id: found.id, symbol: found.symbol })
  }
  const out = await Promise.all(
    coins.slice(0, 2).map(async (c) => {
      try {
        const chart = await qc.fetchQuery({
          queryKey: ['chart', proxyUrl, c.id, OUTLOOK_DAYS],
          queryFn: () => cg.marketChart(c.id, OUTLOOK_DAYS),
          staleTime: 600_000,
        })
        return analyzeMarket(chart?.prices, c)
      } catch {
        return null
      }
    }),
  )
  return out.filter((o): o is Outlook => o !== null)
}
