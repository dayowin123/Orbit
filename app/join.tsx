import { useLocalSearchParams, useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { View } from 'react-native'
import { Body, Button, Card, ErrorCard, ErrorText, H1, H2, Muted, Pill, Row, Screen } from '@/components/ui'
import { useSettings } from '@/components/settings-provider'
import { colors } from '@/constants/theme'
import { networkLabel } from '@/lib/config'
import { ConnectCard } from '@/components/connect-card'
import { useCircles, useLabels, useWalletAddress } from '@/services/hooks'
import { Avatar } from '@/components/avatar'
import { useProfile } from '@/services/profile'
import { upsertCircle } from '@/services/storage'
import { fetchCircle, joinCircle } from '@/services/circle-sync'
import { describeWalletError, useSignText } from '@/services/wallet'
import { decodeInvite } from '@/lib/circle/invite'
import { potUsd, roundDueDate } from '@/lib/circle/rounds'
import { avatarForAddress } from '@/lib/avatars'
import { formatUsd } from '@/lib/pricing'
import { tokensFor } from '@/lib/tokens'
import { shortAddress } from '@/lib/address'

/** Handles orbit://join?v=2&d=<base64url> deep links and scanned invites. */
export default function JoinScreen() {
  const { d, v } = useLocalSearchParams<{ d?: string; v?: string }>()
  const router = useRouter()
  const me = useWalletAddress()
  const qc = useQueryClient()
  const { refresh } = useCircles()
  const { labels } = useLabels()
  const profile = useProfile()
  const sign = useSignText()
  const { settings } = useSettings()
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<{ title: string; message: string } | null>(null)
  const parsed = useMemo(() => {
    try {
      if (v && v !== '1' && v !== '2') throw new Error(`Unsupported invite version ${v}`)
      if (!d) throw new Error('No invite data in this link')
      return { circle: decodeInvite(d), error: null }
    } catch (e) {
      return { circle: null, error: e }
    }
  }, [d, v])
  // The latest member list (people may have joined since this QR was made).
  const live = useQuery({
    queryKey: ['circle-live', parsed.circle?.id],
    queryFn: () => fetchCircle(parsed.circle!.id),
    enabled: !!parsed.circle,
    staleTime: 10_000,
  })

  if (!parsed.circle) {
    return (
      <Screen>
        <H1>Invite problem</H1>
        <ErrorText error={parsed.error} />
      </Screen>
    )
  }
  const c = live.data?.circle ?? parsed.circle
  const profiles = live.data?.profiles ?? {}
  const isMember = !!me && c.members.includes(me)
  // A Circle only acts on its own network (Main or Test).
  const otherNetwork = c.network !== settings.network
  const nameOf = (a: string) => (a === me ? 'You' : labels[a] || profiles[a]?.name || shortAddress(a))
  const avatarOf = (a: string) => (a === me ? profile.avatar : (profiles[a]?.avatar ?? avatarForAddress(a)))
  const done = async (id: string) => {
    refresh()
    qc.invalidateQueries({ queryKey: ['circle-meta'] })
    router.replace(`/circle/${id}`)
  }

  const onJoin = async () => {
    if (!me) return
    setSaving(true)
    setProblem(null)
    try {
      if (isMember) {
        await upsertCircle(c)
        return done(c.id)
      }
      const s = await joinCircle(c.id, me, { name: profile.name, avatar: profile.avatar }, sign)
      await done(s.circle.id)
    } catch (e) {
      const w = describeWalletError(e, 'sign')
      const msg = e instanceof Error ? e.message : String(e)
      setProblem(
        w.cancelled
          ? { title: 'Join cancelled', message: 'You closed the wallet before signing. Tap Join to try again.' }
          : /signature|wallet|authoriz/i.test(msg)
            ? { title: w.title, message: w.message }
            : { title: 'Could not join', message: msg },
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Screen>
      <Row style={{ justifyContent: 'flex-start', gap: 8 }}>
        <H1 style={{ flexShrink: 1 }}>{c.name}</H1>
        {c.network === 'devnet' ? <Pill label="Test" tint={colors.amber} /> : null}
      </Row>
      {otherNetwork ? (
        <ErrorCard
          title={`This Circle is on the ${networkLabel(c.network)} network`}
          message={`Orbit is on ${networkLabel(settings.network)}. Switch to ${networkLabel(c.network)} in Settings > Advanced > Network, then open the invite again.`}
        />
      ) : null}
      <Card>
        <Body>
          {formatUsd(c.amountUsd)} share {c.cadence === 'weekly' ? 'weekly' : 'every 2 weeks'} · {c.members.length}{' '}
          member{c.members.length === 1 ? '' : 's'} · payout {formatUsd(potUsd(c))}
        </Body>
        <Muted>
          Pay in{' '}
          {tokensFor(c.network)
            .map((t) => t.symbol)
            .join(', ')}{' '}
          at the live CoinGecko price.
        </Muted>
        <Muted>Starts {roundDueDate(c, 1).toDateString()}</Muted>
      </Card>
      <Card>
        <H2>Members and payout order</H2>
        {c.members.map((m, i) => (
          <Row key={m}>
            <Row style={{ justifyContent: 'flex-start', gap: 8, flex: 1 }}>
              <Avatar id={avatarOf(m)} size={24} />
              <Body>
                {i + 1}. {nameOf(m)}
                {live.data?.host === m ? ' (host)' : ''}
              </Body>
            </Row>
            <Muted>
              {roundDueDate(c, i + 1)
                .toDateString()
                .slice(4)}
            </Muted>
          </Row>
        ))}
        {me && !isMember ? (
          <Row style={{ justifyContent: 'flex-start', gap: 8, opacity: 0.6 }}>
            <Avatar id={profile.avatar} size={24} />
            <Body>{c.members.length + 1}. You (after joining)</Body>
          </Row>
        ) : null}
      </Card>
      {!me ? (
        <ConnectCard message="Connect your wallet to join this Circle." />
      ) : (
        <View style={{ gap: 8 }}>
          {!isMember ? (
            <Muted>
              Joining asks your wallet to sign a short message (no fee, nothing is sent). Everyone in the Circle will
              see you join.
            </Muted>
          ) : (
            <Muted>You are already in this Circle.</Muted>
          )}
          {problem ? <ErrorCard title={problem.title} message={problem.message} /> : null}
          <Button
            title={isMember ? 'Open Circle' : 'Join Circle'}
            loading={saving}
            disabled={otherNetwork}
            onPress={onJoin}
          />
        </View>
      )}
    </Screen>
  )
}
