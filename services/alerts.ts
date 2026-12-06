import { useQuery, useQueryClient } from '@tanstack/react-query'
import { afterFire, alertTargets, alertUrl, evaluateAlert, PriceAlert, PricePoint } from '@/lib/alerts'
import { usd24hChange, usdPrice } from '@/lib/pricing'
import { CoinGeckoClient } from './coingecko'
import { notifyNow } from './notifications'
import { loadAlerts, loadSettings, saveAlerts } from './storage'

/**
 * Checks every active alert with at most two CoinGecko calls through the proxy:
 * one /simple/price for all coins and one onchain token_price for all Solana mints.
 * Runs from the background task (~every 30 min) and whenever the app opens.
 */
export async function checkAlerts(now = Date.now()): Promise<number> {
  const alerts = await loadAlerts()
  const { coinIds, mints } = alertTargets(alerts)
  if (!coinIds.length && !mints.length) return 0
  const { proxyUrl } = await loadSettings()
  const cg = new CoinGeckoClient(proxyUrl)
  const points: Record<string, PricePoint> = {}
  if (coinIds.length) {
    const prices = await cg.simplePrice(coinIds).catch(() => ({}))
    for (const id of coinIds)
      points[`coin:${id}`] = { priceUsd: usdPrice(prices, id), change24hPct: usd24hChange(prices, id) }
  }
  if (mints.length) {
    const quotes = await cg
      .onchainQuotes(mints)
      .catch(() => ({}) as Awaited<ReturnType<CoinGeckoClient['onchainQuotes']>>)
    for (const m of mints) {
      const q = quotes[m]
      if (q) points[`token:${m}`] = { priceUsd: q.usd, change24hPct: q.change24hPct }
    }
  }
  let fired = 0
  const next: PriceAlert[] = []
  for (const a of alerts) {
    const r = evaluateAlert(a, points[`${a.kind}:${a.ref}`], now)
    if (r.fire && r.title) {
      fired++
      await notifyNow(r.title, r.body ?? '', alertUrl(a)).catch(() => {})
      next.push(afterFire(a, now))
    } else next.push(a)
  }
  if (fired) await saveAlerts(next)
  return fired
}

export function useAlerts() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['alerts'], queryFn: loadAlerts, staleTime: Infinity })
  const refresh = () => qc.invalidateQueries({ queryKey: ['alerts'] })
  return {
    alerts: q.data ?? [],
    refresh,
    async add(a: PriceAlert) {
      await saveAlerts([...(await loadAlerts()), a])
      await refresh()
    },
    async remove(id: string) {
      await saveAlerts((await loadAlerts()).filter((x) => x.id !== id))
      await refresh()
    },
  }
}
