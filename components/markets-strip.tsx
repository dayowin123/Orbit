import { useRouter } from 'expo-router'
import { Image, Pressable, ScrollView, View } from 'react-native'
import { colors, radius, space } from '@/constants/theme'
import { useStripMarkets } from '@/services/hooks'
import { formatUsd } from '@/lib/pricing'
import { Sparkline } from './sparkline'
import { Change, Muted, Num, Row, SectionHeader, Text } from './ui'

/**
 * Horizontal markets strip: BTC, SOL, ETH, SKR, BONK, JUP with a 7-day CoinGecko line and the 24h
 * change. Prices tick every 10 s on a paid CoinGecko plan (60 s on Demo); tap a card for the full chart.
 */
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
          : rows.map((m) => (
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
                <Num style={{ fontWeight: '600' }} numberOfLines={1}>
                  {m.current_price != null ? formatUsd(m.current_price) : '—'}
                </Num>
                <Change pct={m.price_change_percentage_24h} />
                {m.sparkline_in_7d?.price ? (
                  <Sparkline values={m.sparkline_in_7d.price} width={112} height={34} />
                ) : null}
              </Pressable>
            ))}
      </ScrollView>
      {q.error ? (
        <Muted>Markets are unavailable right now. Pull down to retry.</Muted>
      ) : (
        <Muted style={{ fontSize: 11 }}>Live every {Math.round(q.tickMs / 1000)} s · 7-day lines · 24h change</Muted>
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
