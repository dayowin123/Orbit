import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Image, Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  Attribution,
  Body,
  Button,
  Card,
  Change,
  Divider,
  Field,
  H1,
  Muted,
  Num,
  Row,
  SectionHeader,
  Segmented,
  styles,
} from '@/components/ui'
import { Icon } from '@/components/icon'
import { MarketsStrip } from '@/components/markets-strip'
import { colors, space } from '@/constants/theme'
import { useCoinSearch, useSolanaMovers, useTrending, useTrendingPools } from '@/services/discover'
import { useAlerts } from '@/services/alerts'
import { describeAlert } from '@/lib/alerts'
import { extractMint } from '@/lib/onchain'
import { formatUsd } from '@/lib/pricing'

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
    <Pressable
      onPress={p.onPress}
      style={({ pressed }) => ({ paddingVertical: 10, opacity: pressed ? 0.7 : 1 })}
      accessibilityRole="button"
    >
      <Row>
        <Row style={{ flex: 1, justifyContent: 'flex-start', gap: space.md }}>
          {p.thumb ? (
            <Image source={{ uri: p.thumb }} style={{ width: 28, height: 28, borderRadius: 14 }} />
          ) : (
            <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: colors.cardAlt }} />
          )}
          <View style={{ flex: 1 }}>
            <Body style={{ fontWeight: '600' }} numberOfLines={1}>
              {p.symbol}
            </Body>
            <Muted numberOfLines={1}>{p.name}</Muted>
          </View>
        </Row>
        <View style={{ alignItems: 'flex-end' }}>
          <Num>{p.price != null ? formatUsd(p.price) : '—'}</Num>
          <Change pct={p.change} />
        </View>
      </Row>
    </Pressable>
  )
}

/** Discover: search, markets with live charts, CoinGecko trending, Solana ecosystem movers, trending pools, alerts. */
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
        contentContainerStyle={[styles.body, { paddingBottom: 48, gap: space.lg }]}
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
        <Field
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Search coin or paste token address"
          accessibilityLabel="Search coin or paste token address"
          left={<Icon name="search" size={18} color={colors.muted} />}
          right={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={query ? 'Clear search' : 'Scan a token QR'}
              hitSlop={8}
              onPress={() => (query ? setQuery('') : router.push('/scan?mode=token'))}
            >
              <Icon name={query ? 'close' : 'scan'} size={18} color={colors.muted} />
            </Pressable>
          }
        />
        {mint ? <Button title="Check this token before you buy" onPress={() => router.push(`/token/${mint}`)} /> : null}
        {!mint && query.trim().length >= 2 ? (
          <Card style={{ paddingVertical: space.sm }}>
            {search.isLoading ? <Muted>Searching…</Muted> : null}
            {(search.data ?? []).slice(0, 8).map((c, i) => (
              <View key={c.id}>
                {i ? <Divider /> : null}
                <Pressable onPress={() => router.push(`/coin/${c.id}`)} style={{ paddingVertical: 8 }}>
                  <Row>
                    <Row style={{ justifyContent: 'flex-start', gap: space.md, flex: 1 }}>
                      {c.thumb ? (
                        <Image source={{ uri: c.thumb }} style={{ width: 24, height: 24, borderRadius: 12 }} />
                      ) : null}
                      <Body numberOfLines={1} style={{ flex: 1 }}>
                        <Body style={{ fontWeight: '600' }}>{c.symbol.toUpperCase()}</Body>
                        <Muted> {c.name}</Muted>
                      </Body>
                    </Row>
                    <Muted>{c.market_cap_rank ? `#${c.market_cap_rank}` : ''}</Muted>
                  </Row>
                </Pressable>
              </View>
            ))}
            {search.data && !search.data.length ? <Muted>No coins found.</Muted> : null}
          </Card>
        ) : null}

        <MarketsStrip />

        <View style={{ gap: space.sm }}>
          <SectionHeader title="Trending on CoinGecko" />
          <Card style={{ paddingVertical: space.xs }}>
            {trending.error ? <Muted>Trending is unavailable right now.</Muted> : null}
            {(trending.data ?? []).slice(0, 7).map((c, i) => (
              <View key={c.id}>
                {i ? <Divider /> : null}
                <CoinRow
                  name={c.name}
                  symbol={c.symbol}
                  thumb={c.thumb}
                  price={c.priceUsd}
                  change={c.change24hPct}
                  onPress={() => router.push(`/coin/${c.id}`)}
                />
              </View>
            ))}
          </Card>
        </View>

        <View style={{ gap: space.sm }}>
          <Row style={{ marginTop: space.sm }}>
            <Body style={{ fontWeight: '600', fontSize: 17 }}>Solana ecosystem movers</Body>
            <Segmented
              options={[
                { value: 'gainers', label: 'Gainers' },
                { value: 'losers', label: 'Losers' },
              ]}
              value={moverSort}
              onChange={setMoverSort}
            />
          </Row>
          <Card style={{ paddingVertical: space.xs }}>
            {movers.error ? <Muted>Movers are unavailable right now.</Muted> : null}
            {sortedMovers.map((m, i) => (
              <View key={m.id}>
                {i ? <Divider /> : null}
                <CoinRow
                  name={m.name}
                  symbol={m.symbol.toUpperCase()}
                  thumb={m.image}
                  price={m.current_price}
                  change={m.price_change_percentage_24h}
                  onPress={() => router.push(`/coin/${m.id}`)}
                />
              </View>
            ))}
          </Card>
        </View>

        <View style={{ gap: space.sm }}>
          <SectionHeader title="Trending Solana pools" />
          <Card style={{ paddingVertical: space.xs }}>
            {pools.error ? <Muted>Trending pools are unavailable right now.</Muted> : null}
            {(pools.data ?? []).slice(0, 8).map((p, i) => (
              <View key={p.address}>
                {i ? <Divider /> : null}
                <Pressable
                  onPress={() => p.baseTokenAddress && router.push(`/token/${p.baseTokenAddress}`)}
                  style={{ paddingVertical: 10 }}
                >
                  <Row>
                    <View style={{ flex: 1 }}>
                      <Body style={{ fontWeight: '600' }} numberOfLines={1}>
                        {p.name}
                      </Body>
                      <Muted numberOfLines={1}>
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
                      <Num>{p.priceUsd != null ? formatUsd(p.priceUsd) : '—'}</Num>
                      <Change pct={p.change24hPct} />
                    </View>
                  </Row>
                </Pressable>
              </View>
            ))}
          </Card>
        </View>

        <View style={{ gap: space.sm }}>
          <SectionHeader title="Your price alerts" />
          <Card>
            {!alerts.length ? <Muted>Open any coin or token and set an alert.</Muted> : null}
            {alerts.map((a) => (
              <Row key={a.id}>
                <Muted
                  style={{ color: a.active ? colors.text : colors.muted, flex: 1 }}
                  onPress={() => router.push(a.kind === 'coin' ? `/coin/${a.ref}` : `/token/${a.ref}`)}
                >
                  {describeAlert(a)}
                  {a.active ? '' : ' · done'}
                </Muted>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Remove alert"
                  onPress={() => remove(a.id)}
                  hitSlop={8}
                >
                  <Icon name="close" size={16} color={colors.muted} />
                </Pressable>
              </Row>
            ))}
          </Card>
        </View>
        <Attribution onchain />
      </ScrollView>
    </SafeAreaView>
  )
}
