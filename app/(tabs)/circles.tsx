import { useRouter } from 'expo-router'
import { Pressable, View } from 'react-native'
import { Attribution, Body, Button, Card, H1, H2, Muted, Num, Row, Screen } from '@/components/ui'
import { Icon } from '@/components/icon'
import { colors, space } from '@/constants/theme'
import { useCircleMeta, useCircles, useWalletAddress } from '@/services/hooks'
import { Avatar } from '@/components/avatar'
import { avatarForAddress, resolveAvatar } from '@/lib/avatars'
import { useSettings } from '@/components/settings-provider'
import { currentRound, payoutRoundFor, potUsd, roundDueDate } from '@/lib/circle/rounds'
import { formatUsd } from '@/lib/pricing'

export default function CirclesScreen() {
  const router = useRouter()
  const { circles } = useCircles()
  const me = useWalletAddress()
  const { meta } = useCircleMeta()
  const { settings } = useSettings()
  const avatarOf = (circleId: string, a: string) =>
    a === me ? resolveAvatar(settings.avatarId, me) : (meta[circleId]?.profiles[a]?.avatar ?? avatarForAddress(a))
  return (
    <Screen>
      <H1>Circles</H1>
      <Muted>
        Save together in dollars. Everyone pays the same share each round in USDC, USDT, SOL, BTC or ETH on Solana,
        priced live by CoinGecko. Members take turns collecting the total payout.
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
          <Muted>
            Create one and share the QR, or scan a friend&apos;s invite. Circles you are added to show up here by
            themselves.
          </Muted>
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
                      <Muted>Payout</Muted>
                      <Num style={{ fontWeight: '600' }}>{formatUsd(potUsd(c))}</Num>
                    </View>
                    <View>
                      <Muted>Members</Muted>
                      <Num style={{ fontWeight: '600' }}>{c.members.length}</Num>
                    </View>
                  </Row>
                  <Row style={{ justifyContent: 'flex-start', gap: 0 }}>
                    {c.members.slice(0, 6).map((m, i) => (
                      <View
                        key={m}
                        style={{ marginLeft: i ? -8 : 0, borderRadius: 13, borderWidth: 2, borderColor: colors.card }}
                      >
                        <Avatar id={avatarOf(c.id, m)} size={22} />
                      </View>
                    ))}
                    {c.members.length > 6 ? <Muted> +{c.members.length - 6}</Muted> : null}
                  </Row>
                  <Body style={{ color: colors.muted, fontSize: 13 }}>
                    {c.cadence === 'weekly' ? 'Weekly' : 'Every 2 weeks'} ·{' '}
                    {info.stage === 'not_started'
                      ? `starts ${info.dueDate.toDateString()}`
                      : info.stage === 'completed'
                        ? 'completed'
                        : c.members.length < 2
                          ? 'waiting for members'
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
