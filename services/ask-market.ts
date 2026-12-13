import {
  describeCompare,
  describeHistory,
  describeMovers,
  describePrice,
  describeTrending,
  MarketQuestion,
  SEEKER_ANSWER,
} from '@/lib/ask-local'
import { CoinGeckoDiscovery } from './coingecko'

/**
 * Answers a market or Seeker question with the CoinGecko calls the app already makes through the
 * Teza8 proxy (/coins/markets, /search/trending, /coins/{id}/market_chart). No AI needed.
 */
export async function answerMarket(
  proxyUrl: string,
  q: MarketQuestion,
): Promise<{ text: string; usedCoinGecko: boolean }> {
  if (q.kind === 'seeker_phone') return { text: SEEKER_ANSWER, usedCoinGecko: false }
  const cg = new CoinGeckoDiscovery(proxyUrl)
  if (q.kind === 'top_gainers' || q.kind === 'top_losers') {
    const rows = await cg.categoryMarketsTop()
    return { text: describeMovers(rows, q.kind === 'top_gainers' ? 'up' : 'down'), usedCoinGecko: true }
  }
  if (q.kind === 'trending') return { text: describeTrending(await cg.trending()), usedCoinGecko: true }
  if (q.kind === 'history') {
    const chart = await cg.marketChart(q.id, q.days)
    return {
      text: describeHistory(
        q.label,
        q.days,
        chart.prices.map((p) => p[1]),
      ),
      usedCoinGecko: true,
    }
  }
  if (q.kind === 'compare') return { text: describeCompare(await cg.markets(q.ids)), usedCoinGecko: true }
  const row = await cg.coinMarket(q.id)
  return { text: describePrice(q.label, row), usedCoinGecko: true }
}
