import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback } from 'react'
import { Pressable, View } from 'react-native'
import {
  Attribution,
  Button,
  Card,
  H2,
  Muted,
  Pill,
  ProgressBar,
  Row,
  Screen,
  ScreenHeader,
  Stat,
  Text,
} from '@/components/ui'
import { Icon } from '@/components/icon'
import { colors, space } from '@/constants/theme'
import { useCircleMeta, useCirclePayments, useCircles, useLabels, useWalletAddress } from '@/services/hooks'
import { Avatar } from '@/components/avatar'
import { FocusedTeza8Logo } from '@/components/teza8-logo-animated'
import { Lively, PopIn, Reveal } from '@/components/motion'
import { avatarForAddress, resolveAvatar } from '@/lib/avatars'
import { useSettings } from '@/components/settings-provider'
import { cadenceLabel, circleSummary, shortDay } from '@/lib/circle/summary'
import { Circle } from '@/lib/circle/types'
import { formatUsd } from '@/lib/pricing'
import { checkPaymentsAuto } from '@/services/background'
import { shortAddress } from '@/lib/address'

/** Overlapping member avatars (at most 5, then +N). */
function AvatarStack({ members, avatarOf }: { members: string[]; avatarOf: (a: string) => number }) {
  return (
    <Row style={{ justifyContent: 'flex-start', gap: 0 }}>
      {members.slice(0, 5).map((m, i) => (
        <View key={m} style={{ marginLeft: i ? -8 : 0 }}>
          <PopIn delay={i * 60}>
            <Lively size={28} subtle index={i} style={{ borderRadius: 14, borderWidth: 2, borderColor: colors.card }}>
              <Avatar id={avatarOf(m)} size={24} />
            </Lively>
          </PopIn>
        </View>
      ))}
      {members.length > 5 ? (
        <Text style={{ fontSize: 12, color: colors.muted, marginLeft: space.xs }}>+{members.length - 5}</Text>
      ) : null}
    </Row>
  )
}

/** One Circle at a glance: name and status, share, cadence, members, this round's progress, next payout. */
function CircleCard({
  circle,
  me,
  avatarOf,
  nameOf,
  onPress,
}: {
  circle: Circle
  me: string | null
  avatarOf: (a: string) => number
  nameOf: (a: string) => string
  onPress: () => void
}) {
  const payments = useCirclePayments(circle)
  const s = circleSummary(circle, payments.data, me)
  const statusTint =
    s.stage === 'active'
      ? colors.accent
      : s.stage === 'completed'
        ? colors.green
        : s.stage === 'waiting'
          ? colors.amber
          : colors.muted
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${circle.name}`} onPress={onPress}>
      {({ pressed }) => (
        <Card style={{ gap: space.md, opacity: pressed ? 0.85 : 1 }}>
          <Row>
            <View style={{ flex: 1, gap: 2 }}>
              <H2 style={{ flexShrink: 1 }}>{circle.name}</H2>
              <Muted>
                {formatUsd(circle.amountUsd)} · {cadenceLabel(circle.cadence)}
              </Muted>
            </View>
            <Pill label={s.status} tint={statusTint} />
            <Icon name="chevronRight" size={16} color={colors.faint} />
          </Row>

          <Row style={{ gap: space.md }}>
            <Stat label="Share" value={formatUsd(circle.amountUsd)} />
            <Stat label="Payout" value={s.payoutUsd > 0 ? formatUsd(s.payoutUsd) : 'Not set'} />
            <Stat label="Members" value={String(circle.members.length)} />
          </Row>

          {s.stage === 'active' ? (
            <View style={{ gap: 6 }}>
              <Row>
                <Muted>This round</Muted>
                <Muted style={{ fontVariant: ['tabular-nums'] }}>
                  {payments.isLoading ? 'checking…' : `${s.paid} of ${s.owed} paid`}
                </Muted>
              </Row>
              <ProgressBar value={s.progress} tint={s.paid === s.owed && s.owed > 0 ? colors.green : colors.accent} />
            </View>
          ) : null}

          <Row>
            <AvatarStack members={circle.members} avatarOf={avatarOf} />
            <Muted numberOfLines={1} style={{ flexShrink: 1, textAlign: 'right' }}>
              {s.stage === 'completed'
                ? s.myRound
                  ? `You collected in round ${s.myRound}`
                  : 'All rounds done'
                : s.stage === 'waiting'
                  ? 'Share the invite'
                  : s.collector === me
                    ? `You collect ${shortDay(s.payoutDate)}`
                    : `${nameOf(s.collector)} collects ${shortDay(s.payoutDate)}`}
            </Muted>
          </Row>
        </Card>
      )}
    </Pressable>
  )
}

export default function CirclesScreen() {
  const router = useRouter()
  const { circles } = useCircles()
  const { labels } = useLabels()
  const me = useWalletAddress()
  const { meta } = useCircleMeta()
  const { settings } = useSettings()
  const avatarOf = (circleId: string, a: string) =>
    a === me ? resolveAvatar(settings.avatarId, me) : (meta[circleId]?.profiles[a]?.avatar ?? avatarForAddress(a))
  const nameOf = (circleId: string, a: string) =>
    a === me ? 'You' : labels[a] || meta[circleId]?.profiles[a]?.name || shortAddress(a)

  // New Circle payments are looked for whenever this tab is shown (at most once a minute).
  const hasCircles = circles.length > 0
  useFocusEffect(
    useCallback(() => {
      if (hasCircles) checkPaymentsAuto().catch(() => 0)
    }, [hasCircles]),
  )

  return (
    <Screen>
      <Reveal index={0}>
        <ScreenHeader
          logo
          title="Circles"
          subtitle="Save together in dollars. Everyone pays the same share each round; members take turns collecting the payout."
        />
      </Reveal>

      {circles.length === 0 ? (
        <Reveal index={1}>
          <Card style={{ alignItems: 'center', gap: space.md, paddingVertical: space.xl }}>
            <FocusedTeza8Logo size={56} />
            <H2>No Circles yet</H2>
            <Muted style={{ textAlign: 'center' }}>
              Start one with friends or family and share the invite. Circles you are added to appear here by themselves.
            </Muted>
            <Button
              title="New Circle"
              icon="plus"
              onPress={() => router.push('/circle/new')}
              style={{ alignSelf: 'stretch' }}
            />
            <Muted onPress={() => router.push('/scan')}>Have an invite? Scan it</Muted>
          </Card>
        </Reveal>
      ) : (
        <>
          <Reveal index={1}>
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
          </Reveal>
          <View style={{ gap: space.md }}>
            {circles.map((c, i) => (
              <Reveal key={c.id} index={i + 2}>
                <CircleCard
                  key={c.id}
                  circle={c}
                  me={me}
                  avatarOf={(a) => avatarOf(c.id, a)}
                  nameOf={(a) => nameOf(c.id, a)}
                  onPress={() => router.push(`/circle/${c.id}`)}
                />
              </Reveal>
            ))}
          </View>
        </>
      )}
      <Attribution />
    </Screen>
  )
}
