/**
 * Activity across both of the user's wallets (Teza8 Wallet and Phantom), read from Solana RPC:
 * getSignaturesForAddress for each address, then the parsed transactions, 15 per wallet per page.
 * The first page is cached on the phone so the list shows at once and survives a bad connection.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useInfiniteQuery } from '@tanstack/react-query'
import { PublicKey } from '@solana/web3.js'
import { useEffect, useState } from 'react'
import { ActivityItem, ActivityTx, ActivityWallet, mergeActivity, parseActivity } from '@/lib/activity'
import { KNOWN_MINT_IDS } from '@/lib/config'
import { getConnection } from './solana'

const PAGE = 15
const CACHE_KEY = 'teza8.activity.v1'

interface Cursor {
  teza8?: string | null
  phantom?: string | null
}
export interface ActivityPage {
  items: ActivityItem[]
  next: Cursor | null
}

async function pageFor(
  owner: string,
  wallet: ActivityWallet,
  before: string | undefined,
  otherWallet: string | null,
): Promise<{ items: ActivityItem[]; last: string | null }> {
  const conn = getConnection()
  const sigs = await conn.getSignaturesForAddress(new PublicKey(owner), { limit: PAGE, before })
  if (!sigs.length) return { items: [], last: null }
  const txs = (await conn.getParsedTransactions(
    sigs.map((s) => s.signature),
    { maxSupportedTransactionVersion: 0 },
  )) as unknown as (ActivityTx | null)[]
  const items: ActivityItem[] = []
  txs.forEach((tx, i) => {
    const it = parseActivity(tx, owner, wallet, { mints: KNOWN_MINT_IDS, otherWallet })
    if (it) items.push(it.time === null ? { ...it, time: sigs[i].blockTime ?? null } : it)
  })
  return { items, last: sigs.length < PAGE ? null : sigs[sigs.length - 1].signature }
}

export function useActivity(teza8: string | null, phantom: string | null) {
  const [cached, setCached] = useState<ActivityPage | null>(null)
  const key = `${teza8 ?? '-'}|${phantom ?? '-'}`
  useEffect(() => {
    AsyncStorage.getItem(CACHE_KEY)
      .then((raw) => {
        if (!raw) return
        const c = JSON.parse(raw) as { key: string; page: ActivityPage }
        if (c.key === key) setCached(c.page)
      })
      .catch(() => {})
  }, [key])
  const q = useInfiniteQuery({
    queryKey: ['activity', teza8, phantom],
    enabled: !!(teza8 || phantom),
    initialPageParam: {} as Cursor,
    queryFn: async ({ pageParam }): Promise<ActivityPage> => {
      const first = !pageParam.teza8 && !pageParam.phantom
      const t = teza8 && pageParam.teza8 !== null ? pageFor(teza8, 'teza8', pageParam.teza8, phantom) : null
      const p = phantom && pageParam.phantom !== null ? pageFor(phantom, 'phantom', pageParam.phantom, teza8) : null
      const [a, b] = await Promise.all([t ?? Promise.resolve(null), p ?? Promise.resolve(null)])
      const next: Cursor = { teza8: a ? a.last : null, phantom: b ? b.last : null }
      const page: ActivityPage = {
        items: mergeActivity([a?.items ?? [], b?.items ?? []]),
        next: next.teza8 || next.phantom ? next : null,
      }
      if (first) AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ key, page })).catch(() => {})
      return page
    },
    getNextPageParam: (last) => last.next ?? undefined,
    staleTime: 60_000,
    refetchInterval: 120_000,
  })
  const live = q.data ? mergeActivity(q.data.pages.map((p) => p.items)) : null
  return {
    items: live ?? cached?.items ?? [],
    fromCache: !live && !!cached,
    loading: q.isLoading && !cached,
    error: q.error,
    hasMore: !!q.hasNextPage,
    loadingMore: q.isFetchingNextPage,
    loadMore: () => {
      q.fetchNextPage()
    },
    refresh: () => {
      q.refetch()
    },
    refreshing: q.isRefetching,
  }
}

/** The last cached first page of activity (both wallets), for Ask's context. Never hits the network. */
export async function loadCachedActivity(): Promise<ActivityItem[]> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY)
    if (!raw) return []
    const c = JSON.parse(raw) as { page?: ActivityPage }
    return Array.isArray(c.page?.items) ? c.page!.items : []
  } catch {
    return []
  }
}
