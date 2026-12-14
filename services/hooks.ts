import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { useEffect, useMemo, useState } from 'react'
import { useSettings } from '@/components/settings-provider'
import { CoinGeckoClient } from './coingecko'
import { loadPortfolio } from './portfolio'
import { checkGenesis, fetchCirclePayments } from './solana'
import { loadCircles, loadLabels, loadPaidMarks } from './storage'
import type { CirclePayment } from '@/lib/chain/payments'
import { loadCircleMeta } from './circle-sync'
import { Circle } from '@/lib/circle/types'
import { SKR_COINGECKO_ID } from '@/lib/config'
import { Point, rangeOf, RangeId } from '@/lib/chart'
import { ConvertSide, priceRequest } from '@/lib/convert'
import { lastUpdatedMs, usdPrice } from '@/lib/pricing'
import { isQuoteExpired, makeQuote, Quote, quoteSecondsLeft } from '@/lib/quote'
import { QUOTE_MAX_PRICE_AGE_S, shouldAutoRefreshQuote } from '@/lib/price-basket'
import { coingeckoIdsFor, deploymentOf, PayTokenSymbol, WATCH_ASSETS } from '@/lib/tokens'

export function useWalletAddress(): string | null {
  const { account } = useMobileWallet()
  return account?.publicKey.toBase58() ?? null
}

export function useCoinGecko() {
  const { settings } = useSettings()
  return useMemo(() => new CoinGeckoClient(settings.proxyUrl), [settings.proxyUrl])
}

export function usePortfolio() {
  const address = useWalletAddress()
  const { settings } = useSettings()
  return useQuery({
    queryKey: ['portfolio', address, settings.proxyUrl],
    queryFn: () => loadPortfolio(address!, settings.proxyUrl),
    enabled: !!address,
    refetchInterval: 120_000,
  })
}

/** Live USD prices for every payable token plus SKR (one /simple/price call). */
export function useMarket() {
  const { settings } = useSettings()
  const cg = useCoinGecko()
  return useQuery({
    queryKey: ['market', settings.proxyUrl],
    queryFn: () => cg.simplePrice([...coingeckoIdsFor(), SKR_COINGECKO_ID]),
    refetchInterval: 60_000,
  })
}

/**
 * Coins in the markets strip on Home and Discover (one /coins/markets call with 7-day sparklines),
 * in display order: Seeker (SKR) first, then BTC.
 */
export const STRIP_COINS = ['seeker', 'bitcoin', 'solana', 'ethereum', 'bonk', 'jupiter-exchange-solana'] as const

/**
 * How often the markets strip ticks. 10 s needs a paid CoinGecko plan (Analyst: 500 calls/min); on
 * the free Demo plan (30 calls/min, 10k calls/month) it stays at 60 s so the key never runs dry.
 */
export const STRIP_TICK_MS = { pro: 10_000, demo: 60_000 } as const

export function stripTickMs(plan: string | undefined): number {
  return plan === 'pro' ? STRIP_TICK_MS.pro : STRIP_TICK_MS.demo
}

export function useProxyPlan() {
  const { settings } = useSettings()
  const cg = useCoinGecko()
  return useQuery({
    queryKey: ['plan', settings.proxyUrl],
    queryFn: () => cg.plan(),
    staleTime: 3_600_000,
    retry: 0,
  })
}

export function useStripMarkets() {
  const { settings } = useSettings()
  const cg = useCoinGecko()
  const tick = stripTickMs(useProxyPlan().data)
  // 7-day lines and 24h change: one /coins/markets call every 5 min (the proxy caches 5 min on Demo;
  // the live price ticker below keeps the numbers current in between).
  const base = useQuery({
    queryKey: ['strip', settings.proxyUrl],
    queryFn: async () => {
      const rows = await cg.markets([...STRIP_COINS])
      const order = new Map<string, number>(STRIP_COINS.map((id, i) => [id, i]))
      return [...rows].sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99))
    },
    refetchInterval: 300_000,
    staleTime: 295_000,
  })
  // Live price ticker: one /simple/price call every `tick` (10 s on Analyst, 60 s on Demo).
  const live = useQuery({
    queryKey: ['strip-live', settings.proxyUrl],
    queryFn: () => cg.simplePrice([...STRIP_COINS]),
    refetchInterval: tick,
    staleTime: tick - 1_000,
  })
  const data = useMemo(() => {
    if (!base.data) return base.data
    const p = live.data
    if (!p) return base.data
    return base.data.map((m) => {
      const price = usdPrice(p, m.id)
      const ch = p[m.id]?.usd_24h_change
      return {
        ...m,
        current_price: price ?? m.current_price,
        price_change_percentage_24h: typeof ch === 'number' ? ch : m.price_change_percentage_24h,
      }
    })
  }, [base.data, live.data])
  return { ...base, data, tickMs: tick }
}

/** Live USD price of one coin for the chart's last point (/simple/price, cached 60 s by the proxy on Demo). */
export function useLivePrice(coinId: string | null) {
  const { settings } = useSettings()
  const cg = useCoinGecko()
  return useQuery({
    queryKey: ['live', settings.proxyUrl, coinId],
    queryFn: async () => {
      const p = await cg.simplePrice([coinId!])
      return { price: usdPrice(p, coinId!), at: lastUpdatedMs(p, coinId!) ?? Date.now() }
    },
    enabled: !!coinId,
    // CoinGecko refreshes this price about once a minute, so polling faster only re-reads the cache.
    refetchInterval: 60_000,
    staleTime: 55_000,
  })
}

/** Coin-page chart for a range. 1D refreshes every 60 s, 7D every 5 min (the proxy caches 5 min). */
export function useCoinChart(coinId: string | null, range: RangeId) {
  const { settings } = useSettings()
  const cg = useCoinGecko()
  const r = rangeOf(range)
  return useQuery({
    queryKey: ['coinchart', settings.proxyUrl, coinId, r.days],
    queryFn: async (): Promise<Point[]> => (await cg.marketChart(coinId!, r.days)).prices,
    enabled: !!coinId && !coinId.startsWith('mint:'),
    refetchInterval: r.refreshMs || false,
    staleTime: r.refreshMs ? r.refreshMs - 5_000 : 600_000,
  })
}

/** Currencies the converter offers (/simple/supported_vs_currencies, cached a day). */
export function useSupportedCurrencies() {
  const { settings } = useSettings()
  const cg = useCoinGecko()
  return useQuery({
    queryKey: ['vs', settings.proxyUrl],
    queryFn: () => cg.supportedVsCurrencies(),
    staleTime: 86_400_000,
  })
}

/** Prices for a converter pair: one /simple/price call for both sides. Refreshes every 60 s. */
export function useConvertPrices(from: ConvertSide, to: ConvertSide) {
  const { settings } = useSettings()
  const cg = useCoinGecko()
  const req = priceRequest(from, to)
  return useQuery({
    queryKey: ['convert', settings.proxyUrl, req.ids.join(','), req.vs.join(',')],
    queryFn: () => cg.simplePriceIn(req.ids, req.vs),
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
}

/** Prices watch view: BTC, ETH, LTC and the payable tokens, with 7-day sparklines (/coins/markets). */
export function useWatchMarkets() {
  const { settings } = useSettings()
  const cg = useCoinGecko()
  return useQuery({
    queryKey: ['markets', settings.proxyUrl],
    queryFn: () => cg.markets(WATCH_ASSETS.map((a) => a.coingeckoId)),
    refetchInterval: 300_000,
  })
}

/** 7-day (or longer) USD price history for one coin (/coins/{id}/market_chart). */
export function useMarketChart(coinId: string | null, days = 7) {
  const { settings } = useSettings()
  const cg = useCoinGecko()
  return useQuery({
    queryKey: ['chart', settings.proxyUrl, coinId, days],
    queryFn: () => cg.marketChart(coinId!, days),
    enabled: !!coinId && !coinId.startsWith('mint:'),
    staleTime: 600_000,
  })
}

/** Price history for several coins at once (used to cross-check the price each Circle payment quoted). */
export function usePriceHistories(coinIds: string[], days = 30) {
  const { settings } = useSettings()
  const cg = useCoinGecko()
  const ids = [...new Set(coinIds)].sort()
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['chart', settings.proxyUrl, id, days],
      queryFn: () => cg.marketChart(id, days),
      staleTime: 600_000,
    })),
  })
  const byId: Record<string, [number, number][]> = {}
  ids.forEach((id, i) => {
    const d = results[i]?.data
    if (d?.prices) byId[id] = d.prices
  })
  return byId
}

/**
 * A live CoinGecko quote for paying `usd` in `token`. The quote expires after
 * 60 seconds and is refetched automatically; `secondsLeft` drives the countdown.
 */
export function useQuote(token: PayTokenSymbol | null, usd: number | null) {
  const { settings } = useSettings()
  const cg = useCoinGecko()
  const q = useQuery<Quote>({
    queryKey: ['quote', settings.proxyUrl, token, usd],
    queryFn: async () => {
      const t = deploymentOf(token!)
      // Never priced from an old or stale proxy copy (the quote itself is valid 60 s).
      const prices = await cg.simplePrice([t.coingeckoId], { maxAgeS: QUOTE_MAX_PRICE_AGE_S })
      const price = usdPrice(prices, t.coingeckoId)
      if (price === null || price <= 0) throw new Error(`CoinGecko has no USD price for ${t.symbol} right now`)
      return makeQuote({
        token: t.symbol,
        coingeckoId: t.coingeckoId,
        usd: usd!,
        priceUsd: price,
        decimals: t.decimals,
        stable: t.stable,
        priceUpdatedAt: lastUpdatedMs(prices, t.coingeckoId),
      })
    },
    enabled: !!token && !!usd && usd > 0,
    staleTime: Infinity,
    gcTime: 0,
    retry: 1,
  })
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const expired = !!q.data && isQuoteExpired(q.data, now)
  const { refetch, isFetching, isError, errorUpdatedAt } = q
  // After a failed refresh, wait a little before the next automatic try (no tight retry loop).
  const due = shouldAutoRefreshQuote({ expired, fetching: isFetching, hasError: isError, errorAt: errorUpdatedAt, now })
  useEffect(() => {
    if (due) refetch()
  }, [due, refetch])
  return {
    quote: q.data ?? null,
    expired,
    secondsLeft: q.data ? quoteSecondsLeft(q.data, now) : 0,
    loading: q.isFetching,
    error: q.error,
    refresh: () => refetch(),
  }
}

export function useGenesis() {
  const address = useWalletAddress()
  return useQuery({
    queryKey: ['genesis', address],
    queryFn: () => checkGenesis(address!),
    enabled: !!address,
    staleTime: 3_600_000,
  })
}

export function useCircles() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['circles'], queryFn: loadCircles, staleTime: Infinity })
  return { ...q, circles: q.data ?? [], refresh: () => qc.invalidateQueries({ queryKey: ['circles'] }) }
}

export function useLabels() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['labels'], queryFn: loadLabels, staleTime: Infinity })
  return { labels: q.data ?? {}, refresh: () => qc.invalidateQueries({ queryKey: ['labels'] }) }
}

export function useCirclePayments(circle: Circle | undefined) {
  return useQuery({
    queryKey: ['payments', circle?.id],
    queryFn: () => fetchCirclePayments(circle!),
    enabled: !!circle,
    refetchInterval: 60_000,
  })
}

/** Shared Circle info from the proxy: member names/avatars, host, activity (cached on the phone). */
export function useCircleMeta() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['circle-meta'], queryFn: loadCircleMeta, staleTime: Infinity })
  return { meta: q.data ?? {}, refresh: () => qc.invalidateQueries({ queryKey: ['circle-meta'] }) }
}

/**
 * /coins/markets rows (price, 24h change, 7-day hourly sparkline, icon URL) for any set of coins:
 * the wallet card's line and coin icons, and the Pay-with icons. Refreshes every 5 min.
 */
export function useCoinMarkets(coinIds: string[]) {
  const { settings } = useSettings()
  const cg = useCoinGecko()
  const ids = [...new Set(coinIds.filter((id) => id && !id.startsWith('mint:')))].sort()
  return useQuery({
    queryKey: ['coin-markets', settings.proxyUrl, ids.join(',')],
    queryFn: () => cg.markets(ids),
    enabled: ids.length > 0,
    refetchInterval: 300_000,
    staleTime: 240_000,
  })
}

/** Rounds this phone just paid (optimistic, until the chain shows the payment). */
export function usePaidMarks() {
  const q = useQuery({ queryKey: ['paid-marks'], queryFn: loadPaidMarks, staleTime: 30_000 })
  return q.data ?? []
}

/** Chain payments of several Circles at once (shares the ['payments', id] cache with each Circle). */
export function useCirclesPayments(circles: Circle[]) {
  const qs = useQueries({
    queries: circles.map((c) => ({
      queryKey: ['payments', c.id],
      queryFn: () => fetchCirclePayments(c),
      refetchInterval: 60_000,
      staleTime: 30_000,
    })),
  })
  const out: Record<string, CirclePayment[] | undefined> = {}
  circles.forEach((c, i) => (out[c.id] = qs[i]?.data))
  return out
}
