import { RefreshControl, ScrollView, View } from 'react-native'
import { Attribution, Body, Card, H1, H2, Muted, Row, styles } from '@/components/ui'
import { Sparkline } from '@/components/sparkline'
import { colors } from '@/constants/theme'
import { useSettings } from '@/components/settings-provider'
import { useWatchMarkets } from '@/services/hooks'
import { formatUsd } from '@/lib/pricing'
import { isPayable, WATCH_ASSETS } from '@/lib/tokens'

/**
 * Prices watch view: native BTC, ETH and LTC plus the payable tokens, from
 * CoinGecko /coins/markets with 7-day sparklines. LTC (and native BTC/ETH) are
 * watch-only: CoinGecko lists no Solana token for Litecoin, and native BTC/ETH
 * live on their own chains (pay with cbBTC / whETH on Solana mainnet instead).
 */
export default function PricesScreen() {
  const { settings } = useSettings()
  const markets = useWatchMarkets()
  const byId = new Map((markets.data ?? []).map((m) => [m.id, m]))

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: 48 }]}
        refreshControl={
          <RefreshControl
            tintColor={colors.text}
            refreshing={markets.isFetching}
            onRefresh={() => {
              markets.refetch()
            }}
          />
        }
      >
        <H1>Prices</H1>
        <Muted>
          Live US dollar prices from CoinGecko, with the last 7 days. Litecoin and native BTC/ETH are shown for
          watching; Circles are paid with Solana tokens.
        </Muted>
        {markets.error ? <Muted>Price service unreachable. Check the proxy URL in Settings.</Muted> : null}
        <Card>
          {WATCH_ASSETS.map((a) => {
            const m = byId.get(a.coingeckoId)
            const ch = m?.price_change_percentage_24h ?? null
            const payable = a.payWith ? isPayable(a.payWith, settings.network) : false
            return (
              <View key={a.coingeckoId} style={{ paddingVertical: 8, gap: 2 }}>
                <Row>
                  <View style={{ flex: 1 }}>
                    <H2>
                      {a.symbol} <Muted>{a.name}</Muted>
                    </H2>
                  </View>
                  {m?.sparkline_in_7d?.price ? <Sparkline values={m.sparkline_in_7d.price} /> : null}
                  <View style={{ alignItems: 'flex-end', minWidth: 96 }}>
                    <Body>{m?.current_price != null ? formatUsd(m.current_price) : markets.isLoading ? '…' : '—'}</Body>
                    {ch !== null ? (
                      <Muted style={{ color: ch >= 0 ? colors.green : colors.red }}>
                        {ch >= 0 ? '▲' : '▼'} {Math.abs(ch).toFixed(2)}%
                      </Muted>
                    ) : null}
                  </View>
                </Row>
                <Muted>
                  {payable && a.payWith && a.payWith !== a.symbol
                    ? `Pay Circles with ${a.payWith} on ${settings.network}.`
                    : payable
                      ? `Payable on ${settings.network}.`
                      : a.note}
                </Muted>
              </View>
            )
          })}
        </Card>
        <Attribution />
      </ScrollView>
    </View>
  )
}
