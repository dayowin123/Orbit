import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  Attribution,
  Body,
  Button,
  Card,
  Change,
  Display,
  Muted,
  Num,
  Row,
  SectionHeader,
  styles,
  Text,
} from '@/components/ui'
import { Avatar } from '@/components/avatar'
import { Icon, IconName } from '@/components/icon'
import { ConnectCard } from '@/components/connect-card'
import { MarketsStrip } from '@/components/markets-strip'
import { NamePrompt } from '@/components/name-prompt'
import { AnimatedGreeting, PopIn, PulseRing, Reveal } from '@/components/motion'
import { AnimatedTeza8Logo } from '@/components/teza8-logo-animated'
import { colors, radius, space } from '@/constants/theme'
import { useCircles, useGenesis, useMarket, usePortfolio, useStripMarkets, useWalletAddress } from '@/services/hooks'
import { useProfile } from '@/services/profile'
import { circleEventText, daysUntil, nextCircleEvent } from '@/lib/circle/rounds'
import { formatUsd, usd24hChange, usdPrice } from '@/lib/pricing'
import { greetingParts } from '@/lib/greeting'
import { tokensFor } from '@/lib/tokens'
import { shortAddress } from '@/lib/address'

/** Greeting text that follows the phone's clock (re-checked every minute). */
function useGreeting(name: string) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(t)
  }, [])
  return greetingParts(now, name)
}

function Action({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        alignItems: 'center',
        gap: 6,
        paddingVertical: space.md,
        borderRadius: radius.lg,
        backgroundColor: colors.card,
        borderWidth: 0.5,
        borderColor: colors.border,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Icon name={icon} size={20} color={colors.text} />
      <Text style={{ fontSize: 12, fontWeight: '500', color: colors.muted }}>{label}</Text>
    </Pressable>
  )
}

export default function HomeScreen() {
  const router = useRouter()
  const address = useWalletAddress()
  const profile = useProfile()
  const portfolio = usePortfolio()
  const market = useMarket()
  const strip = useStripMarkets()
  const genesis = useGenesis()
  const { circles } = useCircles()
  const hello = useGreeting(profile.name)
  const ev = address ? nextCircleEvent(circles, address) : null
  const days = ev ? daysUntil(ev.date) : null

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NamePrompt visible={profile.needsNamePrompt} onSave={profile.setName} onSkip={profile.skipNamePrompt} />
      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: 48, gap: space.lg }]}
        refreshControl={
          <RefreshControl
            tintColor={colors.text}
            refreshing={portfolio.isFetching || market.isFetching}
            onRefresh={() => {
              portfolio.refetch()
              market.refetch()
              strip.refetch()
            }}
          />
        }
      >
        <Row style={{ alignItems: 'center', gap: space.md }}>
          <AnimatedTeza8Logo size={34} variant="idle" />
          <View style={{ flex: 1 }}>
            <AnimatedGreeting prefix={hello.prefix} name={hello.name} />
            <Reveal index={2}>
              <Muted>
                {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
              </Muted>
            </Reveal>
          </View>
          <PopIn delay={120}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open profile"
              onPress={() => router.push('/profile')}
              hitSlop={6}
            >
              <PulseRing size={40}>
                <Avatar id={profile.avatar} size={40} />
              </PulseRing>
            </Pressable>
          </PopIn>
        </Row>

        <Reveal index={1}>
          {!address ? (
            <ConnectCard />
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Wallet value. Open holdings"
              onPress={() => router.push('/profile')}
              style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
            >
              <Card style={{ gap: space.xs }}>
                <Row>
                  <Muted>Wallet value</Muted>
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
                <Display>
                  {portfolio.data ? formatUsd(portfolio.data.totalUsd) : portfolio.isLoading ? '…' : '—'}
                </Display>
                {portfolio.data && portfolio.data.totalUsd > 0 ? (
                  <Row style={{ justifyContent: 'flex-start', gap: 6 }}>
                    <Num style={{ color: portfolio.data.change24hUsd >= 0 ? colors.green : colors.red, fontSize: 13 }}>
                      {portfolio.data.change24hUsd >= 0 ? '+' : '−'}
                      {formatUsd(Math.abs(portfolio.data.change24hUsd))}
                    </Num>
                    <Change pct={portfolio.data.change24hPct} />
                    <Muted>24h</Muted>
                  </Row>
                ) : null}
                {portfolio.error ? <Muted>Could not load balances. Pull down to retry.</Muted> : null}
                <Row style={{ justifyContent: 'flex-start', gap: 2, marginTop: 2 }}>
                  <Text style={{ fontSize: 12, color: colors.accent, fontWeight: '500' }}>Holdings</Text>
                  <Icon name="chevronRight" size={14} color={colors.accent} />
                </Row>
              </Card>
            </Pressable>
          )}
        </Reveal>

        <Reveal index={2}>
          <Row style={{ gap: space.sm }}>
            <Action icon="calculator" label="Convert" onPress={() => router.push('/convert')} />
            <Action icon="scan" label="Scan" onPress={() => router.push('/scan')} />
            <Action icon="plus" label="New Circle" onPress={() => router.push('/circle/new')} />
            <Action icon="ask" label="Ask" onPress={() => router.push('/voice')} />
          </Row>
        </Reveal>

        <Reveal index={3}>
          <MarketsStrip />
        </Reveal>

        <Reveal index={4} style={{ gap: space.sm }}>
          <SectionHeader title="Next in your Circles" action="All" onAction={() => router.push('/circles')} />
          <Card>
            {!address ? (
              <Muted>Connect a wallet to see your Circles.</Muted>
            ) : ev ? (
              <>
                <Muted>
                  {ev.circleName} · round {ev.round} ·{' '}
                  {days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}
                </Muted>
                <Body style={{ fontWeight: '600' }}>{circleEventText(ev)}</Body>
                <Button
                  title={ev.kind === 'pay' && ev.amountUsd > 0 ? 'Pay now' : 'View Circle'}
                  variant={ev.kind === 'pay' && ev.amountUsd > 0 ? 'primary' : 'secondary'}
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
        </Reveal>

        <Reveal index={5} style={{ gap: space.sm }}>
          <SectionHeader title="Pay-with prices" action="All prices" onAction={() => router.push('/prices')} />
          <Card style={{ gap: space.md }}>
            {tokensFor().map((t) => {
              const p = market.data ? usdPrice(market.data, t.coingeckoId) : null
              const ch = market.data ? usd24hChange(market.data, t.coingeckoId) : null
              return (
                <Row key={t.symbol}>
                  <View>
                    <Body style={{ fontWeight: '600' }}>{t.symbol}</Body>
                    <Muted>{t.name}</Muted>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Num>{p !== null ? formatUsd(p) : '…'}</Num>
                    <Change pct={ch} />
                  </View>
                </Row>
              )
            })}
            {market.error ? <Muted>Price service unreachable. Check the proxy URL in Settings.</Muted> : null}
          </Card>
        </Reveal>
        <Attribution />
      </ScrollView>
    </SafeAreaView>
  )
}
