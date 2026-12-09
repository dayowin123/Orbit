import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, Linking, Share, View } from 'react-native'
import QRCode from 'react-native-qrcode-svg'
import * as Clipboard from 'expo-clipboard'
import { Attribution, Body, Button, Card, ErrorText, Field, H1, H2, Muted, Row, Screen } from '@/components/ui'
import { Avatar } from '@/components/avatar'
import { Icon } from '@/components/icon'
import { PredictionRounds } from '@/components/prediction-rounds'
import { useProfile } from '@/services/profile'
import { useSettings } from '@/components/settings-provider'
import { colors, space } from '@/constants/theme'
import {
  useCircleMeta,
  useCirclePayments,
  useCircles,
  useLabels,
  useMarket,
  usePriceHistories,
  useWalletAddress,
} from '@/services/hooks'
import { removeCircle, setLabel, upsertCircle } from '@/services/storage'
import { publishCircle, syncCircles } from '@/services/circle-sync'
import { expectScan } from '@/services/scan-bus'
import { activityLine } from '@/lib/circle/sync'
import { avatarForAddress } from '@/lib/avatars'
import { roundStatus } from '@/lib/chain/payments'
import { checkQuotedPrice, potSummary } from '@/lib/circle/ledger'
import { currentRound, potUsd, recipientForRound, roundDueDate, totalRounds } from '@/lib/circle/rounds'
import { buildInviteUrl, buildShareUrl } from '@/lib/circle/invite'
import { formatTokenAmount, formatUsd } from '@/lib/pricing'
import { formatUnits } from '@/lib/quote'
import { isValidAddress, shortAddress } from '@/lib/address'
import { DEFAULT_PROXY_URL, explorerTxUrl } from '@/lib/config'
import { getPayToken, tokensFor } from '@/lib/tokens'

export default function CircleScreen() {
  const { id, share } = useLocalSearchParams<{ id: string; share?: string }>()
  const router = useRouter()
  const { circles, refresh } = useCircles()
  const { labels, refresh: refreshLabels } = useLabels()
  const me = useWalletAddress()
  const circle = circles.find((c) => c.id === id)
  const { meta, refresh: refreshMeta } = useCircleMeta()
  const shared = circle ? meta[circle.id] : undefined
  const [refreshing, setRefreshing] = useState(false)
  const [checkedAt, setCheckedAt] = useState<Date | null>(null)
  const [newAddr, setNewAddr] = useState('')
  const [newName, setNewName] = useState('')
  const [addBusy, setAddBusy] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const market = useMarket()
  const profile = useProfile()
  const { settings } = useSettings()
  const payments = useCirclePayments(circle)
  const histories = usePriceHistories(
    (payments.data ?? []).map((p) => getPayToken(p.token)?.coingeckoId).filter((x): x is string => !!x),
  )

  // Once per screen open (the Circle object changes every time sync brings news).
  const hasCircle = !!circle
  useEffect(() => {
    if (share && hasCircle) Alert.alert('Circle created', 'Share the QR code or link so members can join.')
  }, [share, hasCircle])

  if (!circle) {
    return (
      <Screen>
        <H2>Circle not found</H2>
        <Muted>It may have been removed from this phone. Scan the invite again to re-add it.</Muted>
      </Screen>
    )
  }

  const info = currentRound(circle)
  const round = info.round
  const status = roundStatus(circle, payments.data ?? [], round)
  const name = (a: string) => (a === me ? 'You' : labels[a] || shared?.profiles[a]?.name || shortAddress(a))
  // Everyone gets a picture: yours, the one a member chose, or one derived from their wallet.
  const mark = (address: string) => (
    <Avatar
      id={address === me ? profile.avatar : (shared?.profiles[address]?.avatar ?? avatarForAddress(address))}
      size={22}
    />
  )
  const iHost = !!me && (shared ? shared.host === me : circle.members[0] === me)
  const waiting = circle.members.length < 2

  const refreshAll = async () => {
    setRefreshing(true)
    try {
      await Promise.all([
        payments.refetch(),
        syncCircles(me, { profile: { name: profile.name, avatar: profile.avatar } }).catch(() => 0),
      ])
      refresh()
      refreshMeta()
      setCheckedAt(new Date())
    } finally {
      setRefreshing(false)
    }
  }

  const addMember = async () => {
    const a = newAddr.trim()
    if (!isValidAddress(a)) return setAddError('That is not a valid Solana address')
    if (circle.members.includes(a)) return setAddError('That wallet is already in this Circle')
    if (circle.members.length >= 20) return setAddError('A Circle can have at most 20 members')
    setAddBusy(true)
    setAddError(null)
    try {
      const next = { ...circle, members: [...circle.members, a] }
      if (newName.trim()) await setLabel(a, newName.trim())
      await publishCircle(next, {
        host: me!,
        profile: { name: profile.name, avatar: profile.avatar },
        names: newName.trim() ? { [a]: newName.trim() } : {},
      })
      await upsertCircle(next)
      setNewAddr('')
      setNewName('')
      refresh()
      refreshLabels()
      refreshMeta()
      Alert.alert(
        'Member added',
        `${newName.trim() || shortAddress(a)} will see this Circle in Orbit and get a notification.`,
      )
    } catch (e) {
      setAddError(e instanceof Error ? e.message : String(e))
    } finally {
      setAddBusy(false)
    }
  }
  const pot = potUsd(circle)
  const summary = potSummary(status.paid, pot, market.data ?? null)
  const priceCheckOf = (p: (typeof status.paid)[number]) =>
    checkQuotedPrice(p.priceUsd, p.quotedAt, histories[getPayToken(p.token)?.coingeckoId ?? ''])
  const drift =
    summary.currentUsd !== null && summary.contributedUsd > 0 ? summary.currentUsd - summary.contributedUsd : null
  const iOwe = !!me && info.stage !== 'completed' && status.unpaid.includes(me)
  const inviteUrl = buildInviteUrl(circle)
  const shareUrl = buildShareUrl(circle, settings.proxyUrl || DEFAULT_PROXY_URL)

  return (
    <Screen>
      <H1>{circle.name}</H1>
      <Muted>
        {formatUsd(circle.amountUsd)} {circle.cadence === 'weekly' ? 'weekly' : 'every 2 weeks'} ·{' '}
        {circle.members.length} member{circle.members.length === 1 ? '' : 's'}
      </Muted>
      <Muted>
        Pay in{' '}
        {tokensFor()
          .map((t) => t.symbol)
          .join(', ')}{' '}
        at the live CoinGecko price.
      </Muted>

      {waiting ? (
        <Card style={{ borderColor: colors.accent }}>
          <H2>Waiting for members</H2>
          <Muted>
            Share the QR below. When someone scans it and joins, they appear here and you get a notification.
          </Muted>
        </Card>
      ) : null}

      <Card>
        <Muted>
          {info.stage === 'not_started'
            ? 'Round 1 starts'
            : info.stage === 'completed'
              ? 'Final round'
              : `Round ${round} of ${totalRounds(circle)}`}{' '}
          · {info.dueDate.toDateString()}
        </Muted>
        <H2>
          {name(info.recipient)} collect{info.recipient === me ? '' : 's'} this round
        </H2>
        <Body>Payout this round: {formatUsd(pot)}</Body>
        {info.nextRecipient ? (
          <Muted>
            Next: {name(info.nextRecipient)} on {info.nextDueDate?.toDateString()}
          </Muted>
        ) : null}
        {iOwe ? (
          <Button
            title={`Pay your ${formatUsd(circle.amountUsd)} share to ${name(info.recipient)}`}
            onPress={() =>
              router.push({
                pathname: '/confirm',
                params: { kind: 'contribute', circleId: circle.id, round: String(round) },
              })
            }
          />
        ) : me && info.recipient !== me && !status.unpaid.includes(me) && circle.members.includes(me) ? (
          <Row style={{ justifyContent: 'flex-start', gap: 6 }}>
            <Icon name="check" size={16} color={colors.green} />
            <Body style={{ color: colors.green }}>You have paid this round</Body>
          </Row>
        ) : null}
      </Card>

      <Card>
        <Row>
          <H2>Payout so far · round {round}</H2>
          <Muted>{market.isFetching ? 'pricing…' : 'live'}</Muted>
        </Row>
        <H1>
          {formatUsd(summary.contributedUsd)} <Muted>of {formatUsd(summary.targetUsd)}</Muted>
        </H1>
        <Muted>Credited in dollars at the moment each member paid.</Muted>
        {summary.currentUsd !== null && summary.contributedUsd > 0 ? (
          <Body>
            Worth {formatUsd(summary.currentUsd)} now
            {drift !== null && Math.abs(drift) >= 0.01 ? (
              <Body style={{ color: drift >= 0 ? colors.green : colors.red }}>
                {' '}
                ({drift >= 0 ? '+' : ''}
                {formatUsd(drift)} since paid)
              </Body>
            ) : null}
          </Body>
        ) : null}
        {summary.byToken.length ? <Muted>By token</Muted> : null}
        {summary.byToken.map((t) => (
          <Row key={t.token}>
            <Body>{formatTokenAmount(Number(formatUnits(t.amountRaw, t.decimals)), t.token)}</Body>
            <Muted>
              {formatUsd(t.usdAtPayment)} paid{t.usdNow !== null ? ` · ${formatUsd(t.usdNow)} now` : ''}
            </Muted>
          </Row>
        ))}
        {summary.byMember.length ? <Muted>By member</Muted> : null}
        {summary.byMember.map((m) => (
          <View key={m.member} style={{ gap: 2 }}>
            <Row>
              <Body>{name(m.member)}</Body>
              <Body>{formatUsd(m.usdAtPayment)}</Body>
            </Row>
            {m.payments.map((p) => {
              const check = priceCheckOf(p)
              return (
                <Muted key={p.signature}>
                  {formatTokenAmount(Number(formatUnits(p.amountRaw, p.decimals)), p.token)} @ $
                  {p.priceUsd.toLocaleString('en-US', { maximumFractionDigits: 6 })}
                  {check.status === 'ok'
                    ? ' · matches CoinGecko'
                    : check.status === 'mismatch'
                      ? ` · ${(check.deviation * 100).toFixed(1)}% off CoinGecko ($${check.refPrice.toLocaleString('en-US', { maximumFractionDigits: 6 })})`
                      : ''}
                </Muted>
              )
            })}
          </View>
        ))}
        {!summary.byMember.length ? <Muted>No contributions yet this round.</Muted> : null}
      </Card>

      <Card>
        <Row>
          <H2>Who has paid (round {round})</H2>
          <Muted>
            {payments.isFetching ? 'checking…' : `${status.paid.length}/${status.paid.length + status.unpaid.length}`}
          </Muted>
        </Row>
        {status.paid.map((p) => (
          <Row key={p.payer}>
            <Row style={{ justifyContent: 'flex-start', gap: space.sm, flex: 1 }}>
              {mark(p.payer)}
              <Body style={{ flex: 1 }}>
                {name(p.payer)} · {formatUsd(p.usdValue)} in {p.token}
              </Body>
              <Icon name="check" size={16} color={colors.green} />
            </Row>
            <Muted onPress={() => Linking.openURL(explorerTxUrl(p.signature))}>view tx</Muted>
          </Row>
        ))}
        {status.unpaid.map((a) => (
          <Row key={a} style={{ justifyContent: 'flex-start', gap: space.sm }}>
            {mark(a)}
            <Body style={{ color: colors.muted }}>{name(a)} · not paid yet</Body>
          </Row>
        ))}
        {payments.error ? <Muted>Could not read the chain right now. Pull down later.</Muted> : null}
        <Button
          title={refreshing ? 'Checking the chain…' : 'Refresh from chain'}
          icon="refresh"
          variant="secondary"
          loading={refreshing}
          onPress={refreshAll}
        />
        {checkedAt ? <Muted>Checked at {checkedAt.toLocaleTimeString()}</Muted> : null}
      </Card>

      <PredictionRounds circleId={circle.id} me={me} name={name} />

      <Card>
        <H2>Schedule</H2>
        {circle.members.map((_, i) => {
          const r = i + 1
          const done = (payments.data ?? []).filter((p) => p.round === r).length
          return (
            <Row key={r}>
              <Row style={{ justifyContent: 'flex-start', gap: space.sm, flex: 1 }}>
                {mark(recipientForRound(circle, r))}
                <Body
                  style={
                    r === round && info.stage === 'active' ? { color: colors.accent, fontWeight: '600' } : undefined
                  }
                >
                  {r}. {name(recipientForRound(circle, r))}
                </Body>
              </Row>
              <Muted>
                {roundDueDate(circle, r).toDateString().slice(4)} · {done}/{circle.members.length - 1} paid
              </Muted>
            </Row>
          )
        })}
      </Card>

      {iHost ? (
        <Card>
          <H2>Add a member</H2>
          <Muted>They get a notification in Orbit and the Circle shows on their phone.</Muted>
          <Field
            label="Wallet address"
            value={newAddr}
            onChangeText={setNewAddr}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Solana address"
          />
          <Field label="Name (optional)" value={newName} onChangeText={setNewName} placeholder="e.g. Sam" />
          {addError ? <ErrorText error={addError} /> : null}
          <Row style={{ gap: space.sm }}>
            <Button
              title="Scan"
              icon="scan"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={() => {
                expectScan((data) => setNewAddr(data.replace(/^solana:/, '').split('?')[0]))
                router.push('/scan?mode=address')
              }}
            />
            <Button title="Add" icon="plus" loading={addBusy} style={{ flex: 1 }} onPress={addMember} />
          </Row>
        </Card>
      ) : null}

      {shared?.activity.length ? (
        <Card>
          <H2>Activity</H2>
          {[...shared.activity]
            .reverse()
            .slice(0, 8)
            .map((a, i) => (
              <Row key={`${a.t}-${i}`} style={{ justifyContent: 'flex-start', gap: space.sm }}>
                {mark(a.who)}
                <Body style={{ flex: 1 }}>{activityLine(a, name)}</Body>
                <Muted>{new Date(a.t).toDateString().slice(4, 10)}</Muted>
              </Row>
            ))}
        </Card>
      ) : null}

      <Card style={{ alignItems: 'center' }}>
        <H2>Invite members</H2>
        <Muted>
          Friends scan this in Orbit and tap Join. Everyone in the Circle sees them join and gets a notification.
        </Muted>
        <View style={{ backgroundColor: '#fff', padding: 12, borderRadius: 12, marginVertical: space.sm }}>
          <QRCode value={inviteUrl} size={220} ecl="M" />
        </View>
        <Row style={{ gap: space.sm }}>
          <Button
            title="Share link"
            icon="share"
            variant="secondary"
            onPress={() => Share.share({ message: `Join my Orbit Circle "${circle.name}": ${shareUrl}` })}
          />
          <Button
            title="Copy"
            icon="copy"
            variant="secondary"
            onPress={async () => {
              await Clipboard.setStringAsync(shareUrl)
              Alert.alert('Copied', 'Invite link copied')
            }}
          />
        </Row>
      </Card>

      <Button
        title="Remove from this phone"
        variant="danger"
        onPress={() =>
          Alert.alert('Remove Circle?', 'This only removes it from this phone. Payments on chain are unaffected.', [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Remove',
              style: 'destructive',
              onPress: async () => {
                await removeCircle(circle.id)
                refresh()
                router.back()
              },
            },
          ])
        }
      />
      <Attribution />
    </Screen>
  )
}
