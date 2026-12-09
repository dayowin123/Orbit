import * as Clipboard from 'expo-clipboard'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { Alert, Linking, Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { useState } from 'react'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import {
  Attribution,
  Body,
  Button,
  Card,
  Change,
  Display,
  Divider,
  Muted,
  Num,
  Row,
  ScreenHeader,
  SectionHeader,
  styles,
  Text,
} from '@/components/ui'
import { ConnectCard } from '@/components/connect-card'
import { Icon } from '@/components/icon'
import { Sparkline } from '@/components/sparkline'
import { colors, space } from '@/constants/theme'
import { useGenesis, useMarketChart, usePortfolio, useWalletAddress } from '@/services/hooks'
import { PricedHolding } from '@/services/portfolio'
import { resetWalletConnection } from '@/services/wallet'
import { requestTestSol } from '@/services/solana'
import { useSettings } from '@/components/settings-provider'
import { DEVNET_FAUCET_URL } from '@/lib/config'
import { formatTokenAmount, formatUsd } from '@/lib/pricing'
import { seriesValues } from '@/lib/sparkline'
import { shortAddress } from '@/lib/address'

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

/** True for the public devnet faucet's "slow down" answers (429 / airdrop limit). */
function isRateLimit(e: unknown) {
  const m = e instanceof Error ? e.message : String(e)
  return /429|rate|limit|too many|faucet has run dry|airdrop/i.test(m)
}

/**
 * Test network only: asks the devnet RPC for 1 free SOL, waits for it to confirm and refreshes the
 * balance. The public faucet is rate limited, so a refusal offers faucet.solana.com instead.
 */
function TestSolButton({ address, onDone }: { address: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      await requestTestSol(address, 1)
      onDone()
      Alert.alert('1 test SOL added', 'It is devnet SOL for trying Orbit. It has no real value.')
    } catch (e) {
      Alert.alert(
        'No test SOL right now',
        isRateLimit(e)
          ? 'The free devnet faucet is busy or you hit its daily limit. Try again later, or get test SOL on the web faucet.'
          : `The devnet faucet did not answer (${e instanceof Error ? e.message : String(e)}). You can use the web faucet instead.`,
        [
          { text: 'OK', style: 'cancel' },
          { text: 'Open faucet', onPress: () => Linking.openURL(DEVNET_FAUCET_URL) },
        ],
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <View style={{ gap: space.xs, marginTop: space.sm }}>
      <Button title="Get free test SOL" icon="droplet" variant="secondary" loading={busy} onPress={run} />
      <Muted style={{ fontSize: 12, textAlign: 'center' }} onPress={() => Linking.openURL(DEVNET_FAUCET_URL)}>
        Or use faucet.solana.com
      </Muted>
    </View>
  )
}

export default function WalletScreen() {
  const address = useWalletAddress()
  const { disconnect } = useMobileWallet()
  const portfolio = usePortfolio()
  const genesis = useGenesis()
  const router = useRouter()
  const { settings } = useSettings()
  const test = settings.network === 'devnet'

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: 48, gap: space.lg }]}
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
        <ScreenHeader title="Wallet" />
        {!address ? (
          <ConnectCard />
        ) : (
          <>
            <Card style={{ gap: space.xs }}>
              <Row style={{ justifyContent: 'flex-start' }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Copy address"
                  hitSlop={8}
                  onPress={async () => {
                    await Clipboard.setStringAsync(address)
                    Alert.alert('Copied', 'Address copied')
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                >
                  <Muted>{shortAddress(address, 6)}</Muted>
                  <Icon name="copy" size={14} color={colors.muted} />
                </Pressable>
              </Row>
              <Display>{portfolio.data ? formatUsd(portfolio.data.totalUsd) : '…'}</Display>
              {portfolio.data && portfolio.data.totalUsd > 0 ? (
                <Change pct={portfolio.data.change24hPct} suffix="24h" />
              ) : null}
              {genesis.data?.length ? (
                <Row style={{ justifyContent: 'flex-start', gap: 6, marginTop: space.xs }}>
                  <Icon name="shield" size={14} color={colors.amber} />
                  <Text style={{ fontSize: 13, color: colors.amber, fontWeight: '500' }}>
                    Seeker Genesis Token holder
                  </Text>
                </Row>
              ) : null}
              {test ? <TestSolButton address={address} onDone={() => portfolio.refetch()} /> : null}
            </Card>
            <View style={{ gap: space.sm }}>
              <SectionHeader title="Holdings" action="All prices" onAction={() => router.push('/prices')} />
              <Card style={{ paddingVertical: space.xs }}>
                {portfolio.isLoading ? <Muted>Loading…</Muted> : null}
                {portfolio.data?.holdings.map((h, i) => (
                  <View key={h.mint}>
                    {i ? <Divider /> : null}
                    <HoldingRow
                      h={h}
                      onPress={
                        h.coinId && !h.coinId.startsWith('mint:') ? () => router.push(`/coin/${h.coinId}`) : undefined
                      }
                    />
                  </View>
                ))}
                {portfolio.error ? <Muted>Could not load holdings: {(portfolio.error as Error).message}</Muted> : null}
              </Card>
              <Muted style={{ fontSize: 11 }}>
                Lines show the last 7 days of CoinGecko prices. Keep a little SOL for network fees.
              </Muted>
            </View>
            <Button
              title="Disconnect"
              variant="danger"
              icon="logout"
              onPress={() => resetWalletConnection(disconnect)}
            />
          </>
        )}
        <Attribution onchain={portfolio.data?.usedOnchain} />
      </ScrollView>
    </SafeAreaView>
  )
}
