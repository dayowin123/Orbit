import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useSettings } from '@/components/settings-provider'
import { CoinGeckoDiscovery } from './coingecko'
import { parseOnchainToken, parsePools, parseTokenInfo } from '@/lib/onchain'

/**
 * React Query hooks for the CoinGecko-driven screens. Stale times sit at or above the proxy's
 * cache TTLs so the app never asks faster than the Demo plan (30 calls/min) needs.
 */
export function useDiscoveryClient() {
  const { settings } = useSettings()
  return useMemo(() => new CoinGeckoDiscovery(settings.proxyUrl), [settings.proxyUrl])
}

export function useTrending() {
  const cg = useDiscoveryClient()
  return useQuery({ queryKey: ['cg', 'trending', cg], queryFn: () => cg.trending(), staleTime: 300_000 })
}

export function useSolanaMovers() {
  const cg = useDiscoveryClient()
  return useQuery({
    queryKey: ['cg', 'solana-ecosystem', cg],
    queryFn: () => cg.categoryMarkets('solana-ecosystem', 100),
    staleTime: 120_000,
  })
}

/** Trending memecoins: CoinGecko's meme-token category ranked by 24h volume. */
export function useTrendingMemecoins() {
  const cg = useDiscoveryClient()
  return useQuery({
    queryKey: ['cg', 'trending-memecoins', cg],
    queryFn: () => cg.trendingMemecoins(20),
    staleTime: 120_000,
  })
}

export function useCoinSearch(query: string) {
  const cg = useDiscoveryClient()
  const q = query.trim()
  return useQuery({
    queryKey: ['cg', 'search', cg, q.toLowerCase()],
    queryFn: () => cg.searchCoins(q),
    enabled: q.length >= 2,
    staleTime: 600_000,
  })
}

export function useCoinMarket(id: string | undefined) {
  const cg = useDiscoveryClient()
  return useQuery({
    queryKey: ['cg', 'coin', cg, id],
    queryFn: () => cg.coinMarket(id!),
    enabled: !!id,
    staleTime: 60_000,
  })
}

/** Scan before you buy: token data, pools and safety info (three cached onchain calls). */
export function useTokenReport(address: string | undefined) {
  const cg = useDiscoveryClient()
  const token = useQuery({
    queryKey: ['cg', 'onchain-token', cg, address],
    queryFn: async () => parseOnchainToken(await cg.onchainToken(address!)),
    enabled: !!address,
    staleTime: 60_000,
    retry: 0,
  })
  const pools = useQuery({
    queryKey: ['cg', 'onchain-pools', cg, address],
    queryFn: async () => parsePools(await cg.onchainPools(address!)),
    enabled: !!address,
    staleTime: 60_000,
    retry: 0,
  })
  const info = useQuery({
    queryKey: ['cg', 'onchain-info', cg, address],
    queryFn: async () => parseTokenInfo(await cg.onchainInfo(address!)),
    enabled: !!address,
    staleTime: 300_000,
    retry: 0,
  })
  return { token, pools, info }
}
