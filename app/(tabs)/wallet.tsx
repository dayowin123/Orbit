import * as Clipboard from 'expo-clipboard'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { Alert, Linking, RefreshControl, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Attribution, Body, Button, Card, H1, H2, Muted, Row, styles } from '@/components/ui'
import { ConnectCard } from '@/components/connect-card'
import { colors } from '@/constants/theme'
import { useSettings } from '@/components/settings-provider'
import { useGenesis, useMarketChart, usePortfolio, useWalletAddress } from '@/services/hooks'
import { PricedHolding } from '@/services/portfolio'
import { Sparkline } from '@/components/sparkline'
import { formatTokenAmount, formatUsd } from '@/lib/pricing'
import { seriesValues } from '@/lib/sparkline'
import { shortAddress } from '@/lib/address'
import { useRouter } from 'expo-router'

/** One holding with its 7-day CoinGecko sparkline (/coins/{id}/market_chart?days=7). */
function HoldingRow({ h }: { h: PricedHolding }) {
  const chart = useMarketChart(h.amount > 0 && h.coinId && !h.coinId.startsWith('mint:') ? h.coinId : null, 7)
  return (
    <Row style={{ paddingVertical: 6 }}>
      <View style={{ flex: 1 }}>
        <Body>{h.symbol}</Body>
        <Muted>
          {formatTokenAmount(h.amount)}
          {h.priceUsd !== null ? ` · ${formatUsd(h.priceUsd)}` : ' · no price'}
          {h.source === 'geckoterminal' ? ' · onchain' : ''}
        </Muted>
      </View>
      {chart.data ? <Sparkline values={seriesValues(chart.data.prices)} width={72} height={28} /> : null}
      <Body>{h.valueUsd !== null ? formatUsd(h.valueUsd) : '—'}</Body>
    </Row>
  )
}

export default function WalletScreen() {
  const address = useWalletAddress()
  const { disconnect } = useMobileWallet()
  const { settings } = useSettings()
  const portfolio = usePortfolio()
  const genesis = useGenesis()
  const router = useRouter()

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: 48 }]}
        refreshControl={
          <RefreshControl
            tintColor={colors.text}
            refreshing={portfolio.isFetching}
            onRefresh={() => {
              portfolio.refetch()
            }}
          />
        }
      >
        <H1>Wallet</H1>
        {!address ? (
          <ConnectCard />
        ) : (
          <>
            <Card>
              <Row>
                <Muted>{settings.network}</Muted>
                <Muted
                  onPress={async () => {
                    await Clipboard.setStringAsync(address)
                    Alert.alert('Copied', 'Address copied')
                  }}
                >
                  {shortAddress(address, 6)} ⧉
                </Muted>
              </Row>
              <H1>{portfolio.data ? formatUsd(portfolio.data.totalUsd) : '…'}</H1>
              {settings.network === 'devnet' ? (
                <Muted>Devnet: test SOL and USDC are valued at real CoinGecko prices.</Muted>
              ) : null}
              {genesis.data?.length ? <Body style={{ color: colors.amber }}>◆ Seeker Genesis Token holder</Body> : null}
            </Card>
            <Card>
              <H2>Holdings</H2>
              {portfolio.isLoading ? <Muted>Loading…</Muted> : null}
              {portfolio.data?.holdings.map((h) => (
                <HoldingRow key={h.mint} h={h} />
              ))}
              <Muted>Lines show the last 7 days of CoinGecko prices.</Muted>
              {portfolio.error ? <Muted>Could not load holdings: {(portfolio.error as Error).message}</Muted> : null}
            </Card>
            {settings.network === 'devnet' ? (
              <Card>
                <H2>Test funds (devnet, free)</H2>
                <Muted>
                  Get devnet SOL for fees, then devnet USDC from Circle&apos;s faucet (choose Solana Devnet).
                </Muted>
                <Button
                  title="Devnet SOL faucet"
                  variant="secondary"
                  onPress={() => Linking.openURL('https://faucet.solana.com')}
                />
                <Button
                  title="Devnet USDC faucet (Circle)"
                  variant="secondary"
                  onPress={() => Linking.openURL('https://faucet.circle.com')}
                />
              </Card>
            ) : null}
            <Button title="Prices: BTC, ETH, LTC and more" variant="secondary" onPress={() => router.push('/prices')} />
            <Button title="Disconnect" variant="danger" onPress={() => disconnect()} />
          </>
        )}
        <Attribution onchain={portfolio.data?.usedOnchain} />
      </ScrollView>
    </SafeAreaView>
  )
}
