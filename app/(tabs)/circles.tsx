import { useRouter } from 'expo-router'
import { Pressable, View } from 'react-native'
import { Attribution, Body, Button, Card, H1, H2, Muted, Num, Row, Screen } from '@/components/ui'
import { Icon } from '@/components/icon'
import { colors, space } from '@/constants/theme'
import { useCircles, useWalletAddress } from '@/services/hooks'
import { currentRound, payoutRoundFor, potUsd, roundDueDate } from '@/lib/circle/rounds'
import { formatUsd } from '@/lib/pricing'

export default function CirclesScreen() {
  const router = useRouter()
  const { circles } = useCircles()
  const me = useWalletAddress()
  return (
    <Screen>
      <H1>Circles</H1>
      <Muted>
        Save together in dollars. Everyone pays the same share each round in USDC, USDT, SOL, BTC or ETH on Solana,
        priced live by CoinGecko. Members take turns collecting the pot.
      </Muted>
      <Row style={{ gap: space.sm }}>
        <Button title="New Circle" icon="plus" onPress={() => router.push('/circle/new')} style={{ flex: 1 }} />
        <Button
          title="Join with QR"
          icon="scan"
          variant="secondary"
          onPress={() => router.push('/scan')}
          style={{ flex: 1 }}
        />
      </Row>
      {circles.length === 0 ? (
        <Card>
          <H2>No Circles yet</H2>
          <Muted>Create one and share the QR, or scan a friend&apos;s invite.</Muted>
        </Card>
      ) : (
        circles.map((c) => {
          const info = currentRound(c)
          const mine = me ? payoutRoundFor(c, me) : null
          return (
            <Pressable key={c.id} accessibilityRole="button" onPress={() => router.push(`/circle/${c.id}`)}>
              {({ pressed }) => (
                <Card style={{ opacity: pressed ? 0.85 : 1 }}>
                  <Row>
                    <H2 style={{ flex: 1 }}>{c.name}</H2>
                    <Icon name="chevronRight" size={18} color={colors.muted} />
                  </Row>
                  <Row style={{ justifyContent: 'flex-start', gap: space.lg }}>
                    <View>
                      <Muted>Share</Muted>
                      <Num style={{ fontWeight: '600' }}>{formatUsd(c.amountUsd)}</Num>
                    </View>
                    <View>
                      <Muted>Pot</Muted>
                      <Num style={{ fontWeight: '600' }}>{formatUsd(potUsd(c))}</Num>
                    </View>
                    <View>
                      <Muted>Members</Muted>
                      <Num style={{ fontWeight: '600' }}>{c.members.length}</Num>
                    </View>
                  </Row>
                  <Body style={{ color: colors.muted, fontSize: 13 }}>
                    {c.cadence === 'weekly' ? 'Weekly' : 'Every 2 weeks'} ·{' '}
                    {info.stage === 'not_started'
                      ? `starts ${info.dueDate.toDateString()}`
                      : info.stage === 'completed'
                        ? 'completed'
                        : `round ${info.round} of ${c.members.length}`}
                    {mine ? ` · you collect in round ${mine} (${roundDueDate(c, mine).toDateString().slice(4)})` : ''}
                  </Body>
                </Card>
              )}
            </Pressable>
          )
        })
      )}
      <Attribution />
    </Screen>
  )
}
