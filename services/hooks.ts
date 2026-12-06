import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { useEffect, useMemo, useState } from 'react'
import { useSettings } from '@/components/settings-provider'
import { CoinGeckoClient } from './coingecko'
import { loadPortfolio } from './portfolio'
import { checkGenesis, fetchCirclePayments } from './solana'
import { loadCircles, loadLabels } from './storage'
import { Circle } from '@/lib/circle/types'
import { NetworkId, SKR_COINGECKO_ID } from '@/lib/config'
import { lastUpdatedMs, usdPrice } from '@/lib/pricing'
import { isQuoteExpired, makeQuote, Quote, quoteSecondsLeft } from '@/lib/quote'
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
    queryKey: ['portfolio', address, settings.network, settings.proxyUrl],
    queryFn: () => loadPortfolio(address!, settings.network, settings.proxyUrl),
    enabled: !!address,
    refetchInterval: 120_000,
  })
}

/** Live USD prices for every payable token on the current network plus SKR (one /simple/price call). */
export function useMarket(network?: NetworkId) {
  const { settings } = useSettings()
  const cg = useCoinGecko()
  const net = network ?? settings.network
  return useQuery({
    queryKey: ['market', settings.proxyUrl, net],
    queryFn: () => cg.simplePrice([...coingeckoIdsFor(net), SKR_COINGECKO_ID]),
    refetchInterval: 60_000,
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
export function useQuote(token: PayTokenSymbol | null, usd: number | null, network: NetworkId) {
  const { settings } = useSettings()
  const cg = useCoinGecko()
  const q = useQuery<Quote>({
    queryKey: ['quote', settings.proxyUrl, network, token, usd],
    queryFn: async () => {
      const t = deploymentOf(token!, network)
      const prices = await cg.simplePrice([t.coingeckoId])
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
  const { refetch, isFetching } = q
  useEffect(() => {
    if (expired && !isFetching) refetch()
  }, [expired, isFetching, refetch])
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
    queryKey: ['payments', circle?.id, circle?.network],
    queryFn: () => fetchCirclePayments(circle!),
    enabled: !!circle,
    refetchInterval: 60_000,
  })
}
