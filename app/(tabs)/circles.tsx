import { useRouter } from 'expo-router'
import { Pressable } from 'react-native'
import { Attribution, Body, Button, Card, H1, H2, Muted, Row, Screen } from '@/components/ui'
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
        Save together in dollars. Everyone pays the same dollar share each round, in USDC, USDT, SOL, BTC or ETH on
        Solana, priced live by CoinGecko. Members take turns collecting the pot.
      </Muted>
      <Row style={{ gap: 12 }}>
        <Button title="+ New Circle" onPress={() => router.push('/circle/new')} />
        <Button title="Join with QR" variant="secondary" onPress={() => router.push('/scan')} />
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
              <Card>
                <Row>
                  <H2>{c.name}</H2>
                  <Muted>{c.network}</Muted>
                </Row>
                <Body>
                  {formatUsd(c.amountUsd)} {c.cadence} · {c.members.length} members · pot {formatUsd(potUsd(c))}
                </Body>
                <Muted>
                  {info.stage === 'not_started'
                    ? `Starts ${info.dueDate.toDateString()}`
                    : info.stage === 'completed'
                      ? 'Completed'
                      : `Round ${info.round} of ${c.members.length}`}
                  {mine ? ` · you collect in round ${mine} (${roundDueDate(c, mine).toDateString()})` : ''}
                </Muted>
              </Card>
            </Pressable>
          )
        })
      )}
      <Attribution />
    </Screen>
  )
}
