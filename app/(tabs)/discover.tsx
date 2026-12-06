import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Image, Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Attribution, Body, Button, Card, Chip, Field, H1, H2, Muted, Row, styles } from '@/components/ui'
import { colors } from '@/constants/theme'
import { useCoinSearch, useSolanaMovers, useTrending, useTrendingPools } from '@/services/discover'
import { useAlerts } from '@/services/alerts'
import { describeAlert } from '@/lib/alerts'
import { extractMint } from '@/lib/onchain'
import { formatUsd } from '@/lib/pricing'

const pct = (n: number | null | undefined) =>
  n == null ? null : (
    <Muted style={{ color: n >= 0 ? colors.green : colors.red }}>
      {n >= 0 ? '▲' : '▼'} {Math.abs(n).toFixed(2)}%
    </Muted>
  )

const compact = (n: number | null | undefined) =>
  n == null ? '' : `$${Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n)}`

function CoinRow(p: {
  name: string
  symbol: string
  thumb?: string
  price: number | null | undefined
  change: number | null | undefined
  onPress: () => void
}) {
  return (
    <Pressable onPress={p.onPress} style={{ paddingVertical: 8 }} accessibilityRole="button">
      <Row>
        <Row style={{ flex: 1, justifyContent: 'flex-start', gap: 8 }}>
          {p.thumb ? <Image source={{ uri: p.thumb }} style={{ width: 22, height: 22, borderRadius: 11 }} /> : null}
          <Body>
            {p.symbol} <Muted>{p.name}</Muted>
          </Body>
        </Row>
        <View style={{ alignItems: 'flex-end' }}>
          <Body>{p.price != null ? formatUsd(p.price) : '—'}</Body>
          {pct(p.change)}
        </View>
      </Row>
    </Pressable>
  )
}

/** Discover: CoinGecko trending, Solana ecosystem movers, trending Solana pools, search, alerts. */
export default function DiscoverScreen() {
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [moverSort, setMoverSort] = useState<'gainers' | 'losers'>('gainers')
  const trending = useTrending()
  const movers = useSolanaMovers()
  const pools = useTrendingPools()
  const search = useCoinSearch(query)
  const { alerts, remove } = useAlerts()
  const mint = extractMint(query)

  const sortedMovers = [...(movers.data ?? [])]
    .filter((m) => m.price_change_percentage_24h != null && (m.total_volume ?? 0) > 50_000)
    .sort((a, b) =>
      moverSort === 'gainers'
        ? (b.price_change_percentage_24h ?? 0) - (a.price_change_percentage_24h ?? 0)
        : (a.price_change_percentage_24h ?? 0) - (b.price_change_percentage_24h ?? 0),
    )
    .slice(0, 8)

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: 48 }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            tintColor={colors.text}
            refreshing={trending.isFetching || movers.isFetching || pools.isFetching}
            onRefresh={() => {
              trending.refetch()
              movers.refetch()
              pools.refetch()
            }}
          />
        }
      >
        <H1>Discover</H1>
        <Muted>Live market data from CoinGecko for any coin, plus a safety check for any Solana token.</Muted>
        <Field
          label="Search any coin, or paste a Solana token address"
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="bonk, pepe, jupiter… or a mint address"
        />
        {mint ? <Button title="Check this token before you buy" onPress={() => router.push(`/token/${mint}`)} /> : null}
        {!mint && query.trim().length >= 2 ? (
          <Card>
            {search.isLoading ? <Muted>Searching CoinGecko…</Muted> : null}
            {(search.data ?? []).slice(0, 8).map((c) => (
              <Pressable key={c.id} onPress={() => router.push(`/coin/${c.id}`)} style={{ paddingVertical: 6 }}>
                <Row>
                  <Body>
                    {c.symbol.toUpperCase()} <Muted>{c.name}</Muted>
                  </Body>
                  <Muted>{c.market_cap_rank ? `#${c.market_cap_rank}` : ''}</Muted>
                </Row>
              </Pressable>
            ))}
            {search.data && !search.data.length ? <Muted>No coins found.</Muted> : null}
          </Card>
        ) : null}
        <Button title="Scan a token QR" variant="secondary" onPress={() => router.push('/scan?mode=token')} />

        <Card>
          <H2>Trending on CoinGecko</H2>
          {trending.error ? <Muted>Trending is unavailable right now.</Muted> : null}
          {(trending.data ?? []).slice(0, 7).map((c) => (
            <CoinRow
              key={c.id}
              name={c.name}
              symbol={c.symbol}
              thumb={c.thumb}
              price={c.priceUsd}
              change={c.change24hPct}
              onPress={() => router.push(`/coin/${c.id}`)}
            />
          ))}
        </Card>

        <Card>
          <Row>
            <H2>Solana ecosystem movers</H2>
          </Row>
          <Row style={{ justifyContent: 'flex-start' }}>
            <Chip label="Top gainers" active={moverSort === 'gainers'} onPress={() => setMoverSort('gainers')} />
            <Chip label="Top losers" active={moverSort === 'losers'} onPress={() => setMoverSort('losers')} />
          </Row>
          <Muted>24h change among the 100 largest Solana ecosystem coins.</Muted>
          {sortedMovers.map((m) => (
            <CoinRow
              key={m.id}
              name={m.name}
              symbol={m.symbol.toUpperCase()}
              thumb={m.image}
              price={m.current_price}
              change={m.price_change_percentage_24h}
              onPress={() => router.push(`/coin/${m.id}`)}
            />
          ))}
        </Card>

        <Card>
          <H2>Trending Solana pools</H2>
          {pools.error ? <Muted>Trending pools are unavailable right now.</Muted> : null}
          {(pools.data ?? []).slice(0, 8).map((p) => (
            <Pressable
              key={p.address}
              onPress={() => p.baseTokenAddress && router.push(`/token/${p.baseTokenAddress}`)}
              style={{ paddingVertical: 8 }}
            >
              <Row>
                <View style={{ flex: 1 }}>
                  <Body>{p.name}</Body>
                  <Muted>
                    {[
                      p.dex,
                      compact(p.liquidityUsd) && `liq ${compact(p.liquidityUsd)}`,
                      compact(p.volume24hUsd) && `vol ${compact(p.volume24hUsd)}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Muted>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Body>{p.priceUsd != null ? formatUsd(p.priceUsd) : '—'}</Body>
                  {pct(p.change24hPct)}
                </View>
              </Row>
            </Pressable>
          ))}
        </Card>

        <Card>
          <H2>Your price alerts</H2>
          {!alerts.length ? <Muted>Open any coin or token and tap Set alert.</Muted> : null}
          {alerts.map((a) => (
            <Row key={a.id}>
              <Muted
                style={{ color: a.active ? colors.text : colors.muted, flex: 1 }}
                onPress={() => router.push(a.kind === 'coin' ? `/coin/${a.ref}` : `/token/${a.ref}`)}
              >
                {describeAlert(a)}
                {a.active ? '' : ' · done'}
              </Muted>
              <Muted onPress={() => remove(a.id)}>Remove</Muted>
            </Row>
          ))}
        </Card>
        <Attribution onchain />
      </ScrollView>
    </SafeAreaView>
  )
}
