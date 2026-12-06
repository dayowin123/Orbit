import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, Image, RefreshControl, ScrollView, View } from 'react-native'
import { Attribution, Body, Button, Card, Chip, H1, H2, Muted, Row, styles } from '@/components/ui'
import { Sparkline } from '@/components/sparkline'
import { AlertForm } from '@/components/alert-form'
import { colors } from '@/constants/theme'
import { useSettings } from '@/components/settings-provider'
import { useCircles, useLabels, useMarketChart, useWalletAddress } from '@/services/hooks'
import { useCoinMarket } from '@/services/discover'
import { respond } from '@/services/assistant'
import { loadAddressBook } from '@/services/contacts'
import { formatUsd } from '@/lib/pricing'
import { sparkline } from '@/lib/sparkline'
import { tokensFor } from '@/lib/tokens'

const compact = (n: number | null | undefined) =>
  n == null ? '—' : `$${Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(n)}`

/** Coin page: any CoinGecko coin. Price, 24h high/low, market cap, 7d/30d chart, alerts. */
export default function CoinScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const { settings } = useSettings()
  const address = useWalletAddress()
  const { circles } = useCircles()
  const { labels } = useLabels()
  const [days, setDays] = useState<7 | 30>(7)
  const market = useCoinMarket(id)
  const chart = useMarketChart(id ?? null, days)
  const m = market.data
  const values = chart.data?.prices.map((p) => p[1]) ?? []
  const s = sparkline(values, 320, 120)
  const ch = m?.price_change_percentage_24h ?? null
  // "Pay a Circle with this" only for tokens Orbit can actually pay with on this network.
  const payable = tokensFor(settings.network).find((t) => t.coingeckoId === id)

  const payCircle = async () => {
    if (!payable) return
    const r = await respond(
      { type: 'pay_circle', token: payable.symbol },
      {
        address,
        network: settings.network,
        proxyUrl: settings.proxyUrl,
        circles,
        addressBook: await loadAddressBook(labels).catch(() => []),
      },
    )
    if (r.navigate) router.push(r.navigate)
    else Alert.alert('Circles', r.text)
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: m ? `${m.name}` : 'Coin' }} />
      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: 48 }]}
        refreshControl={
          <RefreshControl
            tintColor={colors.text}
            refreshing={market.isFetching}
            onRefresh={() => {
              market.refetch()
              chart.refetch()
            }}
          />
        }
      >
        <Row style={{ justifyContent: 'flex-start', gap: 10 }}>
          {m?.image ? <Image source={{ uri: m.image }} style={{ width: 36, height: 36, borderRadius: 18 }} /> : null}
          <View style={{ flex: 1 }}>
            <H2>
              {m?.name ?? id} <Muted>{m?.symbol?.toUpperCase()}</Muted>
            </H2>
            {m?.market_cap_rank ? <Muted>Rank #{m.market_cap_rank} by market cap</Muted> : null}
          </View>
        </Row>
        {market.error ? <Muted>CoinGecko is unreachable right now. Pull to retry.</Muted> : null}
        <Card>
          <H1>{m?.current_price != null ? formatUsd(m.current_price) : market.isLoading ? '…' : '—'}</H1>
          {ch !== null ? (
            <Body style={{ color: ch >= 0 ? colors.green : colors.red }}>
              {ch >= 0 ? '▲' : '▼'} {Math.abs(ch).toFixed(2)}% in 24h
            </Body>
          ) : null}
          <Row style={{ justifyContent: 'flex-start' }}>
            <Chip label="7 days" active={days === 7} onPress={() => setDays(7)} />
            <Chip label="30 days" active={days === 30} onPress={() => setDays(30)} />
            {s.changePct !== null ? (
              <Muted style={{ color: s.changePct >= 0 ? colors.green : colors.red }}>
                {s.changePct >= 0 ? '+' : ''}
                {s.changePct.toFixed(1)}% over {days} days
              </Muted>
            ) : null}
          </Row>
          {values.length > 1 ? <Sparkline values={values} width={320} height={120} /> : <Muted>Loading chart…</Muted>}
          <Row>
            <Muted>24h high</Muted>
            <Body>{m?.high_24h != null ? formatUsd(m.high_24h) : '—'}</Body>
          </Row>
          <Row>
            <Muted>24h low</Muted>
            <Body>{m?.low_24h != null ? formatUsd(m.low_24h) : '—'}</Body>
          </Row>
          <Row>
            <Muted>Market cap</Muted>
            <Body>{compact(m?.market_cap)}</Body>
          </Row>
          <Row>
            <Muted>24h volume</Muted>
            <Body>{compact(m?.total_volume)}</Body>
          </Row>
          {m?.price_change_percentage_7d_in_currency != null ? (
            <Row>
              <Muted>7d change</Muted>
              <Body>{m.price_change_percentage_7d_in_currency.toFixed(2)}%</Body>
            </Row>
          ) : null}
        </Card>
        {payable ? (
          <Card>
            <H2>Use it in Orbit</H2>
            <Muted>
              {payable.symbol} is payable on {settings.network}. Pay your Circle share with it at this CoinGecko price.
            </Muted>
            <Button title={`Pay a Circle with ${payable.symbol}`} onPress={payCircle} />
          </Card>
        ) : null}
        <Card>
          {id ? (
            <AlertForm
              kind="coin"
              refId={id}
              symbol={m?.symbol?.toUpperCase() ?? id}
              name={m?.name ?? id}
              priceUsd={m?.current_price ?? null}
            />
          ) : null}
        </Card>
        <Attribution />
      </ScrollView>
    </View>
  )
}
