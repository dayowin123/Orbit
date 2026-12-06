import { useRouter } from 'expo-router'
import { RefreshControl, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Attribution, Body, Button, Card, H1, H2, Muted, Row, styles } from '@/components/ui'
import { ConnectCard } from '@/components/connect-card'
import { colors } from '@/constants/theme'
import { useCircles, useGenesis, useMarket, usePortfolio, useWalletAddress } from '@/services/hooks'
import { useSettings } from '@/components/settings-provider'
import { daysUntil, nextCircleEvent } from '@/lib/circle/rounds'
import { changeLabel, formatUsd, usd24hChange, usdPrice } from '@/lib/pricing'
import { SKR_COINGECKO_ID } from '@/lib/config'
import { tokensFor } from '@/lib/tokens'
import { priceLabel } from '@/lib/quote'
import { shortAddress } from '@/lib/address'

export default function HomeScreen() {
  const router = useRouter()
  const address = useWalletAddress()
  const { settings } = useSettings()
  const portfolio = usePortfolio()
  const market = useMarket()
  const genesis = useGenesis()
  const { circles } = useCircles()
  const skr = market.data ? usdPrice(market.data, SKR_COINGECKO_ID) : null
  const skrChange = market.data ? usd24hChange(market.data, SKR_COINGECKO_ID) : null
  const ev = address ? nextCircleEvent(circles, address) : null
  const days = ev ? daysUntil(ev.date) : null

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: 48 }]}
        refreshControl={
          <RefreshControl
            tintColor={colors.text}
            refreshing={portfolio.isFetching || market.isFetching}
            onRefresh={() => {
              portfolio.refetch()
              market.refetch()
            }}
          />
        }
      >
        <Row>
          <H1>Orbit</H1>
          {genesis.data?.length ? (
            <View style={{ backgroundColor: '#3B2F0B', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 }}>
              <Body style={{ color: colors.amber, fontSize: 13 }}>◆ Seeker Genesis</Body>
            </View>
          ) : null}
        </Row>
        {!address ? (
          <ConnectCard />
        ) : (
          <Card>
            <Muted>
              Wallet value · {shortAddress(address)} · {settings.network}
            </Muted>
            <H1>{portfolio.data ? formatUsd(portfolio.data.totalUsd) : portfolio.isLoading ? '…' : '—'}</H1>
            {portfolio.data && portfolio.data.totalUsd > 0 ? (
              <Body style={{ color: portfolio.data.change24hUsd >= 0 ? colors.green : colors.red }}>
                {changeLabel(portfolio.data.change24hUsd, portfolio.data.change24hPct)}
              </Body>
            ) : null}
            {settings.network === 'devnet' ? (
              <Muted>Devnet: test SOL and USDC are valued at real CoinGecko prices for testing.</Muted>
            ) : null}
            {portfolio.error ? <Muted>Could not load balances. Pull to retry.</Muted> : null}
          </Card>
        )}

        <Card>
          <Row>
            <H2>Seeker (SKR)</H2>
            {skrChange !== null ? (
              <Body style={{ color: skrChange >= 0 ? colors.green : colors.red }}>
                {skrChange >= 0 ? '▲' : '▼'} {Math.abs(skrChange).toFixed(2)}% 24h
              </Body>
            ) : null}
          </Row>
          <H1>{skr !== null ? formatUsd(skr) : market.isLoading ? '…' : '—'}</H1>
          {market.error ? <Muted>Price service unreachable. Check the proxy URL in Settings.</Muted> : null}
        </Card>

        <Card>
          <Row>
            <H2>Pay-with prices</H2>
            <Muted onPress={() => router.push('/prices')}>All prices ›</Muted>
          </Row>
          <Muted>What your Circle share costs in each token right now ({settings.network}).</Muted>
          {tokensFor(settings.network).map((t) => {
            const p = market.data ? usdPrice(market.data, t.coingeckoId) : null
            const ch = market.data ? usd24hChange(market.data, t.coingeckoId) : null
            return (
              <Row key={t.symbol}>
                <Body>{p !== null ? priceLabel(t.symbol, p) : `1 ${t.symbol} = …`}</Body>
                {ch !== null ? (
                  <Muted style={{ color: ch >= 0 ? colors.green : colors.red }}>
                    {ch >= 0 ? '▲' : '▼'} {Math.abs(ch).toFixed(2)}%
                  </Muted>
                ) : null}
              </Row>
            )
          })}
        </Card>

        <Card>
          <H2>Next in your Circles</H2>
          {!address ? (
            <Muted>Connect a wallet to see your Circles.</Muted>
          ) : ev ? (
            <>
              <Body>
                {ev.kind === 'collect'
                  ? `You collect a ${formatUsd(ev.amountUsd)} pot`
                  : `Pay your ${formatUsd(ev.amountUsd)} share`}{' '}
                · {ev.circleName} · round {ev.round}
              </Body>
              <Muted>
                {days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`} ({ev.date.toDateString()})
              </Muted>
              <Button
                title={ev.kind === 'pay' ? 'Pay now' : 'View Circle'}
                variant={ev.kind === 'pay' ? 'primary' : 'secondary'}
                onPress={() => router.push(`/circle/${ev.circleId}`)}
              />
            </>
          ) : (
            <>
              <Muted>No upcoming Circle rounds.</Muted>
              <Button title="Start a Circle" variant="secondary" onPress={() => router.push('/circle/new')} />
            </>
          )}
        </Card>

        <Row style={{ gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Button title="🎙  Ask Orbit" variant="secondary" onPress={() => router.push('/voice')} />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Scan invite" variant="secondary" onPress={() => router.push('/scan')} />
          </View>
        </Row>
        <Button title="✦  Discover coins & check tokens" variant="secondary" onPress={() => router.push('/discover')} />
        <Attribution />
      </ScrollView>
    </SafeAreaView>
  )
}
