import { useRouter } from 'expo-router'
import { useRef } from 'react'
import type { HostInstance } from 'react-native'
import { Image, Pressable, ScrollView, View } from 'react-native'
import { colors, radius, space } from '@/constants/theme'
import { useStripMarkets } from '@/services/hooks'
import { useLiveTicks, useOnScreen } from '@/services/live-price'
import { hasLiveFeed } from '@/lib/live'
import { formatUsd } from '@/lib/pricing'
import { LiveSparkline } from './live-chart'
import { RollingPrice } from './rolling-price'
import { DrawIn } from './motion'
import { Change, Muted, Num, Row, SectionHeader, Text } from './ui'

/**
 * Horizontal markets strip: SKR first, then BTC, SOL, ETH, BONK, JUP with a 7-day CoinGecko line and the 24h
 * change. Prices tick every 10 s on a paid CoinGecko plan (60 s on Demo); tap a card for the full chart.
 */
type StripRow = NonNullable<ReturnType<typeof useStripMarkets>['data']>[number]

/**
 * Live card (always on): the price ticks from a free exchange feed every
 * ~2.5 s while the card is on screen, its digits roll, and the 7-day line's tail glides to the
 * live price with a glowing dot. Falls back to the CoinGecko price when the feed is down.
 */
function LiveMarketValue({ m, index }: { m: StripRow; index: number }) {
  const ref = useRef<HostInstance>(null)
  const onScreen = useOnScreen(ref)
  const { ticks, failing } = useLiveTicks(m.id, onScreen)
  const live = !failing && ticks.length ? ticks[ticks.length - 1].v : (m.current_price ?? null)
  return (
    <View ref={ref} collapsable={false} style={{ gap: 4 }}>
      {live != null ? (
        <RollingPrice text={formatUsd(live)} size={15} flash />
      ) : (
        <Num style={{ fontWeight: '600' }}>—</Num>
      )}
      <Change pct={m.price_change_percentage_24h} />
      {m.sparkline_in_7d?.price ? (
        <DrawIn width={112} height={38} delay={index * 90}>
          <LiveSparkline
            values={m.sparkline_in_7d.price}
            live={live}
            changePct={m.price_change_percentage_24h}
            width={112}
            height={38}
          />
        </DrawIn>
      ) : null}
    </View>
  )
}

export function MarketsStrip() {
  const router = useRouter()
  const q = useStripMarkets()
  const rows = q.data ?? []
  return (
    <View style={{ gap: space.sm }}>
      <SectionHeader title="Markets" action="Convert" onAction={() => router.push('/convert')} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: space.sm, paddingRight: space.lg }}
        style={{ marginRight: -space.lg }}
      >
        {rows.length === 0
          ? [0, 1, 2].map((i) => <View key={i} style={[card, { opacity: 0.5 }]} />)
          : rows.map((m, i) => (
              <Pressable
                key={m.id}
                accessibilityRole="button"
                accessibilityLabel={`${m.name} chart`}
                onPress={() => router.push(`/coin/${m.id}`)}
                style={({ pressed }) => [card, pressed && { opacity: 0.8 }]}
              >
                <Row style={{ justifyContent: 'flex-start', gap: 6 }}>
                  {m.image ? (
                    <Image source={{ uri: m.image }} style={{ width: 18, height: 18, borderRadius: 9 }} />
                  ) : null}
                  <Text style={{ fontWeight: '600', fontSize: 13 }}>{m.symbol.toUpperCase()}</Text>
                </Row>
                {hasLiveFeed(m.id) ? (
                  <LiveMarketValue m={m} index={i} />
                ) : (
                  <>
                    <Num style={{ fontWeight: '600' }} numberOfLines={1}>
                      {m.current_price != null ? formatUsd(m.current_price) : '—'}
                    </Num>
                    <Change pct={m.price_change_percentage_24h} />
                    {m.sparkline_in_7d?.price ? (
                      <DrawIn width={112} height={38} delay={i * 90}>
                        <LiveSparkline
                          values={m.sparkline_in_7d.price}
                          live={m.current_price ?? null}
                          changePct={m.price_change_percentage_24h}
                          width={112}
                          height={38}
                        />
                      </DrawIn>
                    ) : null}
                  </>
                )}
              </Pressable>
            ))}
      </ScrollView>
      {q.error ? (
        <Muted>Markets are unavailable right now. Pull down to retry.</Muted>
      ) : (
        <Muted style={{ fontSize: 11 }}>Live prices · 7-day lines · 24h change</Muted>
      )}
    </View>
  )
}

const card = {
  width: 140,
  minHeight: 128,
  padding: space.md,
  gap: 4,
  borderRadius: radius.lg,
  backgroundColor: colors.card,
  borderWidth: 0.5,
  borderColor: colors.border,
} as const
