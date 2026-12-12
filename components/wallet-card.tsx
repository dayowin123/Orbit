import { useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { Image, Pressable, StyleSheet, View } from 'react-native'
import { colors, radius, space } from '@/constants/theme'
import { useCoinMarkets, useGenesis, usePortfolio } from '@/services/hooks'
import { useTeza8Portfolio, useTeza8Wallet } from '@/services/teza8-wallet'
import { ChartRange, portfolioLine, topHoldings } from '@/lib/portfolio-chart'
import { formatUsd } from '@/lib/pricing'
import { shortAddress } from '@/lib/address'
import { Icon } from './icon'
import { LiveSparkline } from './live-chart'
import { DrawIn } from './motion'
import { RollingPrice } from './rolling-price'
import { SendReceiveRow } from './send-receive'
import { Card, Muted, Num, Row, Text } from './ui'

const CHART_H = 64

/**
 * Home's Wallet value card: total (digits roll, flash on change), the change for the chosen range,
 * a live line of the wallet's value (today's holdings × CoinGecko's real hourly prices; draws in on
 * focus, glows, pulsing dot on the last point; green up, red down), then the held coins' real
 * CoinGecko icons and Holdings ›. Send and Receive sit between the line and the footer. Seeker Genesis badge and the short address stay top right.
 */
export function WalletCard({ address }: { address: string }) {
  const router = useRouter()
  const portfolio = usePortfolio()
  const teza8 = useTeza8Wallet()
  const hot = useTeza8Portfolio()
  const genesis = useGenesis()
  const [range, setRange] = useState<ChartRange>('24h')
  const [width, setWidth] = useState(0)
  // Both wallets together: Phantom plus the Teza8 Wallet on this phone.
  const holdings = useMemo(
    () => [...(portfolio.data?.holdings ?? []), ...(hot.data?.holdings ?? [])],
    [portfolio.data, hot.data],
  )
  const markets = useCoinMarkets(holdings.filter((h) => h.amount > 0).map((h) => h.coinId ?? ''))
  const byId = useMemo(() => new Map((markets.data ?? []).map((m) => [m.id, m])), [markets.data])
  const sparks = useMemo(() => {
    const out: Record<string, number[] | undefined> = {}
    for (const m of markets.data ?? []) out[m.id] = m.sparkline_in_7d?.price
    return out
  }, [markets.data])
  const line = useMemo(() => portfolioLine(holdings, sparks, range), [holdings, sparks, range])
  const phantomUsd = portfolio.data?.totalUsd ?? null
  const teza8Usd = teza8.address ? (hot.data?.totalUsd ?? null) : 0
  const total = phantomUsd !== null ? phantomUsd + (teza8Usd ?? 0) : null
  const day = (portfolio.data?.change24hUsd ?? 0) + (hot.data?.change24hUsd ?? 0)
  const dayPct = total && total - day !== 0 ? (day / (total - day)) * 100 : null
  const changeUsd = range === '24h' ? (portfolio.data ? day : null) : (line?.changeUsd ?? null)
  const changePct = range === '24h' ? (portfolio.data ? dayPct : null) : (line?.changePct ?? null)
  const up = (changeUsd ?? 0) >= 0
  const top = topHoldings(holdings, 3)
  const icons = top.map((h) => (h.coinId ? byId.get(h.coinId)?.image : undefined)).filter((x): x is string => !!x)

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Wallet value. Open holdings"
      onPress={() => router.push('/profile')}
      style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
    >
      <Card style={{ gap: space.xs }}>
        <Row>
          <Muted>Total value</Muted>
          <Row style={{ gap: space.sm }}>
            {genesis.data?.length ? (
              <Row style={{ gap: 4 }}>
                <Icon name="shield" size={14} color={colors.amber} />
                <Text style={{ fontSize: 12, color: colors.amber, fontWeight: '500' }}>Seeker Genesis</Text>
              </Row>
            ) : null}
            <Muted>{shortAddress(address)}</Muted>
          </Row>
        </Row>
        <View style={{ marginTop: 4 }}>
          {total !== null ? (
            <RollingPrice text={formatUsd(total)} size={34} weight="bold" flash />
          ) : (
            <Text style={{ fontSize: 34, lineHeight: 42, fontWeight: '700' }}>{portfolio.isLoading ? '…' : '—'}</Text>
          )}
        </View>
        <Row>
          {total !== null && total > 0 && changeUsd !== null ? (
            <Row style={{ justifyContent: 'flex-start', gap: 8 }}>
              <Num style={{ color: up ? colors.green : colors.red, fontSize: 13 }}>
                {up ? '+' : '−'}
                {formatUsd(Math.abs(changeUsd))}
              </Num>
              {changePct !== null ? (
                <Num style={{ color: up ? colors.green : colors.red, fontSize: 13 }}>
                  {up ? '+' : '−'}
                  {Math.abs(changePct).toFixed(2)}%
                </Num>
              ) : null}
              <Muted>{range}</Muted>
            </Row>
          ) : (
            <View />
          )}
          {line ? (
            <Row style={{ gap: 2 }}>
              {(['24h', '7d'] as const).map((r) => (
                <Pressable
                  key={r}
                  accessibilityRole="button"
                  accessibilityState={{ selected: range === r }}
                  accessibilityLabel={`Show ${r}`}
                  hitSlop={6}
                  onPress={() => setRange(r)}
                  style={[styles.range, range === r && styles.rangeOn]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '600', color: range === r ? colors.text : colors.faint }}>
                    {r.toUpperCase()}
                  </Text>
                </Pressable>
              ))}
            </Row>
          ) : null}
        </Row>
        {teza8.address ? (
          <View style={styles.split}>
            <View style={{ flex: 1 }}>
              <Muted style={{ fontSize: 12 }}>Teza8 Wallet</Muted>
              <Num style={{ fontSize: 15 }}>{teza8Usd !== null ? formatUsd(teza8Usd) : '…'}</Num>
            </View>
            <View style={{ flex: 1 }}>
              <Muted style={{ fontSize: 12 }}>Phantom</Muted>
              <Num style={{ fontSize: 15 }}>{phantomUsd !== null ? formatUsd(phantomUsd) : '…'}</Num>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Top up Teza8 Wallet from Phantom"
              onPress={() => router.push('/topup')}
              hitSlop={6}
              style={({ pressed }) => [styles.topup, pressed && { opacity: 0.8 }]}
            >
              <Icon name="plus" size={13} color={colors.text} />
              <Text style={{ fontSize: 12.5, fontWeight: '600' }}>Top up</Text>
            </Pressable>
          </View>
        ) : null}
        {teza8.address && !teza8.backedUp ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/wallet-backup')}
            style={({ pressed }) => [styles.backup, pressed && { opacity: 0.8 }]}
          >
            <Icon name="shield" size={14} color={colors.amber} />
            <Text style={{ fontSize: 12.5, color: colors.amber, flex: 1 }}>Back up your Teza8 Wallet</Text>
            <Icon name="chevronRight" size={13} color={colors.amber} />
          </Pressable>
        ) : null}
        {portfolio.error && !portfolio.data ? <Muted>Can’t reach the Solana network right now. Retrying…</Muted> : null}
        <View
          style={{ height: line ? CHART_H : 0, marginTop: line ? 8 : 0 }}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        >
          {line && width > 0 ? (
            <DrawIn key={range} width={width} height={CHART_H} delay={120}>
              <LiveSparkline
                values={line.values}
                live={total}
                changePct={changePct}
                width={width}
                height={CHART_H}
                strokeWidth={2}
                dot={3.4}
                fill={0.28}
                points={80}
              />
            </DrawIn>
          ) : null}
        </View>
        <SendReceiveRow onSend={() => router.push('/send')} onReceive={() => router.push('/receive')} />
        <View style={styles.foot}>
          <Row style={{ justifyContent: 'flex-start', gap: 10, flex: 1 }}>
            {icons.length ? (
              <View style={{ flexDirection: 'row', paddingLeft: 6 }}>
                {icons.map((uri) => (
                  <Image key={uri} source={{ uri }} style={styles.mini} />
                ))}
              </View>
            ) : null}
            <Muted numberOfLines={1} style={{ flexShrink: 1 }}>
              {top.map((h) => h.symbol).join(', ') || (portfolio.isLoading ? '' : 'No coins yet')}
            </Muted>
          </Row>
          <Row style={{ gap: 2 }}>
            <Text style={{ fontSize: 13, color: colors.accent, fontWeight: '500' }}>Holdings</Text>
            <Icon name="chevronRight" size={14} color={colors.accent} />
          </Row>
        </View>
      </Card>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  split: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  topup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 10,
    backgroundColor: colors.cardAlt,
  },
  backup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(226,183,20,0.08)',
  },
  range: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  rangeOn: { backgroundColor: colors.cardAlt },
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  mini: {
    width: 18,
    height: 18,
    borderRadius: 9,
    marginLeft: -6,
    borderWidth: 2,
    borderColor: colors.card,
    backgroundColor: colors.cardAlt,
  },
})
