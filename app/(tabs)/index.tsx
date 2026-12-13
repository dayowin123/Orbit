import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Image, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { TopGlow } from '@/components/top-glow'
import { Attribution, Body, Button, Card, Change, Muted, Num, Row, SectionHeader, styles, Text } from '@/components/ui'
import { Icon, IconName } from '@/components/icon'
import { ConnectCard } from '@/components/connect-card'
import { MarketsStrip } from '@/components/markets-strip'
import { NamePrompt } from '@/components/name-prompt'
import { AnimatedGreeting, LivelyAvatar, PopIn, PulseRing, Reveal } from '@/components/motion'
import { FocusedTeza8Logo } from '@/components/teza8-logo-animated'
import { colors, radius, space } from '@/constants/theme'
import {
  useCircles,
  useCirclesPayments,
  useCoinMarkets,
  useMarket,
  usePaidMarks,
  usePortfolio,
  useStripMarkets,
  useWalletAddress,
} from '@/services/hooks'
import { PredictionBanner } from '@/components/prediction-banner'
import { isRoundPaid } from '@/lib/circle/paid-marks'
import { WalletCard } from '@/components/wallet-card'
import { RollingPrice } from '@/components/rolling-price'
import { useProfile } from '@/services/profile'
import { circleEventRow, upcomingCircleEvents } from '@/lib/circle/rounds'
import { formatUsd, usd24hChange, usdPrice } from '@/lib/pricing'
import { greetingParts } from '@/lib/greeting'
import { tokensFor } from '@/lib/tokens'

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
  const { circles } = useCircles()
  const hello = useGreeting(profile.name)
  const paymentsById = useCirclesPayments(address ? circles.filter((c) => c.members.includes(address)) : [])
  const marks = usePaidMarks()
  // A share already paid (seen on chain, or signed moments ago on this phone) drops off the list.
  const events = address
    ? upcomingCircleEvents(circles, address).filter(
        (ev) => ev.kind !== 'pay' || !isRoundPaid(ev.circleId, ev.round, address, paymentsById[ev.circleId], marks),
      )
    : []
  const payMarkets = useCoinMarkets(tokensFor().map((t) => t.coingeckoId))
  const payIcons = new Map((payMarkets.data ?? []).map((m) => [m.id, m.image]))

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <TopGlow />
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
          <PopIn>
            <FocusedTeza8Logo size={40} variant="idle" />
          </PopIn>
          <View style={{ flex: 1 }}>
            <AnimatedGreeting prefix={hello.prefix} name={hello.name} />
            <Reveal index={2}>
              <Muted>
                {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
              </Muted>
            </Reveal>
          </View>
          <PopIn delay={120}>
            <PulseRing size={40}>
              <LivelyAvatar
                id={profile.avatar}
                size={40}
                accessibilityLabel="Open profile"
                onPress={() => router.push('/profile')}
              />
            </PulseRing>
          </PopIn>
        </Row>

        <Reveal index={1}>{!address ? <ConnectCard /> : <WalletCard address={address} />}</Reveal>

        <Reveal index={2}>
          <Row style={{ gap: space.sm }}>
            <Action icon="calculator" label="Convert" onPress={() => router.push('/convert')} />
            <Action icon="scan" label="Scan" onPress={() => router.push('/scan')} />
            <Action icon="plus" label="New Circle" onPress={() => router.push('/circle/new')} />
            <Action icon="ask" label="Ask" onPress={() => router.push('/voice')} />
          </Row>
        </Reveal>

        <PredictionBanner circles={circles} me={address} />

        <Reveal index={3}>
          <MarketsStrip />
        </Reveal>

        <Reveal index={4} style={{ gap: space.sm }}>
          <SectionHeader title="Next in your Circles" action="All" onAction={() => router.push('/circles')} />
          <Card style={{ padding: 0, gap: 0 }}>
            {!address ? (
              <View style={{ padding: space.lg }}>
                <Muted>Connect a wallet to see your Circles.</Muted>
              </View>
            ) : events.length ? (
              events.map((ev, i) => {
                const row = circleEventRow(ev)
                return (
                  <Pressable
                    key={ev.circleId}
                    accessibilityRole="button"
                    accessibilityLabel={`${row.title}. ${row.subtitle}`}
                    onPress={() => router.push(`/circle/${ev.circleId}`)}
                    style={({ pressed }) => [home.event, i > 0 && home.eventDivider, pressed && { opacity: 0.85 }]}
                  >
                    <View style={home.dateTile}>
                      <Text style={home.dateDay}>{row.weekday}</Text>
                      <Text style={home.dateNum}>{row.day}</Text>
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ fontSize: 14, fontWeight: '600' }} numberOfLines={1}>
                        {row.title}
                      </Text>
                      <Muted numberOfLines={1}>{row.subtitle}</Muted>
                    </View>
                    <View style={[home.eventBtn, row.action === 'pay' ? home.eventPay : home.eventView]}>
                      <Text
                        style={{
                          fontSize: 12.5,
                          fontWeight: '600',
                          color: row.action === 'pay' ? colors.onAccent : colors.text,
                        }}
                      >
                        {row.action === 'pay' ? 'Pay now' : 'View'}
                      </Text>
                    </View>
                  </Pressable>
                )
              })
            ) : (
              <View style={{ padding: space.lg, gap: space.sm }}>
                <Muted>No upcoming Circle rounds.</Muted>
                <Button title="Start a Circle" variant="secondary" onPress={() => router.push('/circle/new')} />
              </View>
            )}
          </Card>
        </Reveal>

        <Reveal index={5} style={{ gap: space.sm }}>
          <SectionHeader title="Pay-with prices" action="All prices" onAction={() => router.push('/prices')} />
          <Card style={{ gap: 0, paddingVertical: space.xs }}>
            {tokensFor().map((t, i) => {
              const p = market.data ? usdPrice(market.data, t.coingeckoId) : null
              const ch = market.data ? usd24hChange(market.data, t.coingeckoId) : null
              const img = payIcons.get(t.coingeckoId)
              return (
                <Row key={t.symbol} style={[{ paddingVertical: 10, gap: 11 }, i > 0 && home.eventDivider]}>
                  {img ? (
                    <Image source={{ uri: img }} style={home.coin} accessibilityIgnoresInvertColors />
                  ) : (
                    <View style={[home.coin, { backgroundColor: colors.cardAlt }]} />
                  )}
                  <View style={{ flex: 1 }}>
                    <Body style={{ fontWeight: '600' }}>{t.symbol}</Body>
                    <Muted>{t.name}</Muted>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    {p !== null ? <RollingPrice text={formatUsd(p)} size={15} weight="semibold" flash /> : <Num>…</Num>}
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

const home = StyleSheet.create({
  event: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: 14 },
  eventDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  dateTile: { width: 44, alignItems: 'center', borderRadius: 11, backgroundColor: colors.cardAlt, paddingVertical: 6 },
  dateDay: { fontSize: 10, letterSpacing: 0.8, color: colors.muted, fontWeight: '500' },
  dateNum: { fontSize: 17, lineHeight: 21, fontWeight: '700' },
  eventBtn: { paddingVertical: 8, paddingHorizontal: 13, borderRadius: 10 },
  eventPay: { backgroundColor: colors.accent },
  eventView: { backgroundColor: colors.cardAlt },
  coin: { width: 30, height: 30, borderRadius: 15 },
})
