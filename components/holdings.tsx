import { useRouter } from 'expo-router'
import { Pressable, View } from 'react-native'
import { Body, Card, Change, Divider, Muted, Num, Row, SectionHeader } from './ui'
import { Sparkline } from './sparkline'
import { useMarketChart, usePortfolio } from '@/services/hooks'
import { PricedHolding } from '@/services/portfolio'
import { formatTokenAmount, formatUsd } from '@/lib/pricing'
import { seriesValues } from '@/lib/sparkline'
import { space } from '@/constants/theme'

/** One holding with its 7-day CoinGecko sparkline (/coins/{id}/market_chart?days=7). */
function HoldingRow({ h, onPress }: { h: PricedHolding; onPress?: () => void }) {
  const chart = useMarketChart(h.amount > 0 && h.coinId && !h.coinId.startsWith('mint:') ? h.coinId : null, 7)
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => ({ paddingVertical: 10, opacity: pressed ? 0.7 : 1 })}
    >
      <Row>
        <View style={{ flex: 1 }}>
          <Body style={{ fontWeight: '600' }}>{h.symbol}</Body>
          <Muted>
            {formatTokenAmount(h.amount)}
            {h.source === 'geckoterminal' ? ' · onchain price' : h.priceUsd === null ? ' · no price' : ''}
          </Muted>
        </View>
        {chart.data ? <Sparkline values={seriesValues(chart.data.prices)} width={64} height={26} /> : null}
        <View style={{ alignItems: 'flex-end', minWidth: 92 }}>
          <Num>{h.valueUsd !== null ? formatUsd(h.valueUsd) : '—'}</Num>
          <Change pct={h.change24hPct} />
        </View>
      </Row>
    </Pressable>
  )
}

/** The connected wallet's holdings (moved here from the retired Wallet tab; shown on Profile). */
export function HoldingsSection() {
  const router = useRouter()
  const portfolio = usePortfolio()
  return (
    <View style={{ gap: space.sm }}>
      <SectionHeader title="Holdings" action="All prices" onAction={() => router.push('/prices')} />
      <Card style={{ paddingVertical: space.xs }}>
        {portfolio.isLoading ? <Muted>Loading…</Muted> : null}
        {portfolio.data && !portfolio.data.holdings.length ? <Muted>No tokens in this wallet yet.</Muted> : null}
        {portfolio.data?.holdings.map((h, i) => (
          <View key={h.mint}>
            {i ? <Divider /> : null}
            <HoldingRow
              h={h}
              onPress={h.coinId && !h.coinId.startsWith('mint:') ? () => router.push(`/coin/${h.coinId}`) : undefined}
            />
          </View>
        ))}
        {portfolio.error ? <Muted>Could not load holdings: {(portfolio.error as Error).message}</Muted> : null}
      </Card>
      <Muted style={{ fontSize: 11 }}>
        Lines show the last 7 days of CoinGecko prices. Keep a little SOL for network fees.
      </Muted>
    </View>
  )
}
