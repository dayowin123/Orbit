import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { Alert, Image, RefreshControl, View } from 'react-native'
import {
  Attribution,
  Body,
  Button,
  Card,
  Change,
  Display,
  Divider,
  H2,
  Muted,
  Num,
  Row,
  Segmented,
  styles,
  KeyboardAwareScrollView,
} from '@/components/ui'
import { PriceChart } from '@/components/price-chart'
import { AlertForm } from '@/components/alert-form'
import { colors, space } from '@/constants/theme'
import { useSettings } from '@/components/settings-provider'
import { useCircles, useCoinChart, useLabels, useLivePrice, useWalletAddress } from '@/services/hooks'
import { useCoinMarket } from '@/services/discover'
import { respond } from '@/services/assistant'
import { loadAddressBook } from '@/services/contacts'
import { formatUsd } from '@/lib/pricing'
import { formatChartTime, Point, RANGES, RangeId, withLivePoint } from '@/lib/chart'
import { tokensFor } from '@/lib/tokens'

const compact = (n: number | null | undefined) =>
  n == null ? '—' : `$${Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(n)}`

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Row style={{ paddingVertical: 6 }}>
      <Muted>{label}</Muted>
      <Num>{value}</Num>
    </Row>
  )
}

/** Coin page: any CoinGecko coin. Live chart (1D/7D/1M/1Y, touch to scrub), stats, alerts. */
export default function CoinScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const { settings } = useSettings()
  const address = useWalletAddress()
  const { circles } = useCircles()
  const { labels } = useLabels()
  const [range, setRange] = useState<RangeId>('1D')
  const [scrub, setScrub] = useState<Point | null>(null)
  const market = useCoinMarket(id)
  const chart = useCoinChart(id ?? null, range)
  const live = useLivePrice(id ?? null)
  const m = market.data
  // 1D and 7D end at the live /simple/price value, so the line moves between chart refreshes.
  const series = useMemo(
    () => (range === '1D' || range === '7D' ? withLivePoint(chart.data ?? [], live.data ?? null) : (chart.data ?? [])),
    [chart.data, live.data, range],
  )
  const first = series[0]?.[1]
  const lastPrice = live.data?.price ?? m?.current_price ?? series[series.length - 1]?.[1] ?? null
  const shown = scrub ? scrub[1] : lastPrice
  const rangePct = first && shown != null ? ((shown - first) / first) * 100 : null
  const updatedAt = live.data?.at ?? (m?.last_updated ? Date.parse(m.last_updated) : null)
  const payable = tokensFor().find((t) => t.coingeckoId === id)

  const payCircle = async () => {
    if (!payable) return
    const r = await respond(
      { type: 'pay_circle', token: payable.symbol },
      {
        address,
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
      <Stack.Screen options={{ title: m ? m.name : 'Coin' }} />
      <KeyboardAwareScrollView
        contentContainerStyle={[styles.body, { gap: space.lg }]}
        scrollEnabled={!scrub}
        refreshControl={
          <RefreshControl
            tintColor={colors.text}
            refreshing={market.isFetching && !market.isLoading}
            onRefresh={() => {
              market.refetch()
              chart.refetch()
              live.refetch()
            }}
          />
        }
      >
        <Row style={{ justifyContent: 'flex-start', gap: space.md }}>
          {m?.image ? <Image source={{ uri: m.image }} style={{ width: 32, height: 32, borderRadius: 16 }} /> : null}
          <View style={{ flex: 1 }}>
            <H2>
              {m?.name ?? id} <Muted>{m?.symbol?.toUpperCase()}</Muted>
            </H2>
            {m?.market_cap_rank ? <Muted>Rank #{m.market_cap_rank}</Muted> : null}
          </View>
        </Row>
        {market.error ? <Muted>CoinGecko is unreachable right now. Pull down to retry.</Muted> : null}

        <View style={{ gap: space.xs }}>
          <Display>{shown != null ? formatUsd(shown) : market.isLoading ? '…' : '—'}</Display>
          <Row style={{ justifyContent: 'flex-start', gap: space.sm }}>
            <Change pct={rangePct} suffix={scrub ? '' : range === '1D' ? 'today' : `· ${range}`} />
            <Muted>
              {scrub
                ? formatChartTime(scrub[0], range)
                : updatedAt
                  ? `Updated ${new Date(updatedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
                  : ''}
            </Muted>
          </Row>
        </View>

        <View style={{ gap: space.md }}>
          <PriceChart series={series} loading={chart.isLoading} onScrub={setScrub} height={210} />
          <Row>
            <Segmented options={RANGES} value={range} onChange={(r) => setRange(r)} />
            <Muted style={{ fontSize: 11 }}>{range === '1D' ? 'Live · 60 s' : 'Touch to scrub'}</Muted>
          </Row>
          <Attribution />
        </View>

        <Card style={{ paddingVertical: space.sm, gap: 0 }}>
          <Stat label="24h high" value={m?.high_24h != null ? formatUsd(m.high_24h) : '—'} />
          <Divider />
          <Stat label="24h low" value={m?.low_24h != null ? formatUsd(m.low_24h) : '—'} />
          <Divider />
          <Stat label="Market cap" value={compact(m?.market_cap)} />
          <Divider />
          <Stat label="24h volume" value={compact(m?.total_volume)} />
          {m?.price_change_percentage_24h != null ? (
            <>
              <Divider />
              <Row style={{ paddingVertical: 6 }}>
                <Muted>24h change</Muted>
                <Change pct={m.price_change_percentage_24h} />
              </Row>
            </>
          ) : null}
          {m?.price_change_percentage_7d_in_currency != null ? (
            <>
              <Divider />
              <Row style={{ paddingVertical: 6 }}>
                <Muted>7d change</Muted>
                <Change pct={m.price_change_percentage_7d_in_currency} />
              </Row>
            </>
          ) : null}
        </Card>

        <Button
          title={`Convert ${m?.symbol?.toUpperCase() ?? ''}`.trim()}
          icon="calculator"
          variant="secondary"
          onPress={() =>
            router.push({
              pathname: '/convert',
              params: { from: id, fromSymbol: m?.symbol ?? id, fromName: m?.name ?? id },
            })
          }
        />

        {payable ? (
          <Card>
            <H2>Use it in Teza8</H2>
            <Body style={{ color: colors.muted }}>
              Pay your Circle share in {payable.symbol} at this CoinGecko price.
            </Body>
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
      </KeyboardAwareScrollView>
    </View>
  )
}
