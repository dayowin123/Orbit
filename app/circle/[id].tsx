import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, Linking, Share, View } from 'react-native'
import QRCode from 'react-native-qrcode-svg'
import * as Clipboard from 'expo-clipboard'
import {
  Attribution,
  Body,
  Button,
  Card,
  Divider,
  ErrorText,
  Field,
  H1,
  H2,
  ListRow,
  ListSection,
  Muted,
  Pill,
  ProgressBar,
  Row,
  Screen,
  Stat,
} from '@/components/ui'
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
import { cadenceLabel, shortDay } from '@/lib/circle/summary'
import { buildInviteUrl, buildShareUrl } from '@/lib/circle/invite'
import { formatTokenAmount, formatUsd } from '@/lib/pricing'
import { formatUnits } from '@/lib/quote'
import { isValidAddress, shortAddress } from '@/lib/address'
import { DEFAULT_PROXY_URL, explorerTxUrl, networkLabel } from '@/lib/config'
import { getPayToken, tokensFor } from '@/lib/tokens'

export default function CircleScreen() {
  const { id, share } = useLocalSearchParams<{ id: string; share?: string }>()
  const router = useRouter()
  const { circles, all, refresh } = useCircles()
  const { labels, refresh: refreshLabels } = useLabels()
  const me = useWalletAddress()
  const circle = circles.find((c) => c.id === id)
  const elsewhere = !circle ? all.find((c) => c.id === id) : undefined
  const { meta, refresh: refreshMeta } = useCircleMeta()
  const shared = circle ? meta[circle.id] : undefined
  const [refreshing, setRefreshing] = useState(false)
  const [checkedAt, setCheckedAt] = useState<Date | null>(null)
  const [newAddr, setNewAddr] = useState('')
  const [newName, setNewName] = useState('')
  const [addBusy, setAddBusy] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [showAdd, setShowAdd] = useState(false)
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
        <H2>
          {elsewhere ? `${elsewhere.name} is on the ${networkLabel(elsewhere.network)} network` : 'Circle not found'}
        </H2>
        <Muted>
          {elsewhere
            ? `Switch to ${networkLabel(elsewhere.network)} in Settings > Advanced > Network to open it.`
            : 'It may have been removed from this phone. Scan the invite again to re-add it.'}
        </Muted>
      </Screen>
    )
  }

  const info = currentRound(circle)
  const round = info.round
  const rounds = totalRounds(circle)
  const status = roundStatus(circle, payments.data ?? [], round)
  const name = (a: string) => (a === me ? 'You' : labels[a] || shared?.profiles[a]?.name || shortAddress(a))
  // Everyone gets a picture: yours, the one a member chose, or one derived from their wallet.
  const avatarOf = (address: string) =>
    address === me ? profile.avatar : (shared?.profiles[address]?.avatar ?? avatarForAddress(address))
  const iHost = !!me && (shared ? shared.host === me : circle.members[0] === me)
  const waiting = circle.members.length < 2
  const test = circle.network === 'devnet'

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
      setShowAdd(false)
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

  const confirmRemove = () =>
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

  const pot = potUsd(circle)
  const summary = potSummary(status.paid, pot, market.data ?? null)
  const priceCheckOf = (p: (typeof status.paid)[number]) =>
    checkQuotedPrice(p.priceUsd, p.quotedAt, histories[getPayToken(p.token)?.coingeckoId ?? ''])
  const drift =
    summary.currentUsd !== null && summary.contributedUsd > 0 ? summary.currentUsd - summary.contributedUsd : null
  const iOwe = !!me && info.stage !== 'completed' && status.unpaid.includes(me)
  const iPaid = !!me && info.recipient !== me && !status.unpaid.includes(me) && circle.members.includes(me)
  const owed = status.paid.length + status.unpaid.length
  const inviteUrl = buildInviteUrl(circle)
  const shareUrl = buildShareUrl(circle, settings.proxyUrl || DEFAULT_PROXY_URL)
  const paidBy = new Map(status.paid.map((p) => [p.payer, p]))
  const stageLabel =
    info.stage === 'not_started'
      ? `Starts ${shortDay(info.dueDate)}`
      : info.stage === 'completed'
        ? 'Completed'
        : `Round ${round} of ${rounds}`

  return (
    <Screen>
      {/* Header */}
      <View style={{ gap: space.xs }}>
        <Row style={{ justifyContent: 'flex-start', gap: space.sm }}>
          <H1 style={{ flexShrink: 1 }}>{circle.name}</H1>
          {test ? <Pill label="Test" tint={colors.amber} /> : null}
        </Row>
        <Muted>
          {formatUsd(circle.amountUsd)} share · {cadenceLabel(circle.cadence)} · pay in{' '}
          {tokensFor(circle.network)
            .map((t) => t.symbol)
            .join(', ')}
        </Muted>
      </View>

      {/* Overview */}
      <Card style={{ gap: space.md }}>
        <Row style={{ gap: space.md }}>
          <Stat label="Payout" value={formatUsd(pot)} />
          <Stat label="Members" value={String(circle.members.length)} />
          <Stat label="Round" value={info.stage === 'not_started' ? `– / ${rounds}` : `${round} / ${rounds}`} />
        </Row>
      </Card>

      {waiting ? (
        <Card style={{ borderColor: colors.amber }}>
          <Row style={{ justifyContent: 'flex-start', gap: space.sm }}>
            <Icon name="user" size={18} color={colors.amber} />
            <H2>Waiting for members</H2>
          </Row>
          <Muted>Share the invite below. When someone joins, they appear here and you get a notification.</Muted>
        </Card>
      ) : null}

      {/* This round */}
      <Card style={{ gap: space.md }}>
        <Row>
          <Muted>{stageLabel}</Muted>
          <Muted>{info.dueDate.toDateString().slice(4)}</Muted>
        </Row>
        <Row style={{ justifyContent: 'flex-start', gap: space.md }}>
          <Avatar id={avatarOf(info.recipient)} size={40} />
          <View style={{ flex: 1, gap: 2 }}>
            <H2>
              {name(info.recipient)} collect{info.recipient === me ? '' : 's'} {formatUsd(pot)}
            </H2>
            {info.nextRecipient ? (
              <Muted>
                Next: {name(info.nextRecipient)} on {info.nextDueDate ? shortDay(info.nextDueDate) : ''}
              </Muted>
            ) : null}
          </View>
        </Row>
        {!waiting && info.stage !== 'not_started' ? (
          <View style={{ gap: 6 }}>
            <Row>
              <Muted>Paid this round</Muted>
              <Muted style={{ fontVariant: ['tabular-nums'] }}>
                {payments.isFetching && !payments.data ? 'checking…' : `${status.paid.length} of ${owed}`}
              </Muted>
            </Row>
            <ProgressBar
              value={owed ? status.paid.length / owed : 0}
              tint={owed > 0 && status.paid.length === owed ? colors.green : colors.accent}
            />
          </View>
        ) : null}
        {iOwe ? (
          <Button
            title={`Pay your ${formatUsd(circle.amountUsd)} share`}
            onPress={() =>
              router.push({
                pathname: '/confirm',
                params: { kind: 'contribute', circleId: circle.id, round: String(round) },
              })
            }
          />
        ) : iPaid ? (
          <Row style={{ justifyContent: 'flex-start', gap: 6 }}>
            <Icon name="check" size={16} color={colors.green} />
            <Body style={{ color: colors.green }}>You have paid this round</Body>
          </Row>
        ) : null}
      </Card>

      {/* Members */}
      <ListSection
        title={`Members · round ${round}`}
        footer={
          payments.error
            ? 'Could not read the chain right now. Tap Refresh later.'
            : checkedAt
              ? `Checked on chain at ${checkedAt.toLocaleTimeString()}`
              : 'Paid status is read from Solana. Tap a paid member to see the transaction.'
        }
      >
        {circle.members.map((m, i) => {
          const p = paidBy.get(m)
          const collector = m === info.recipient
          return (
            <ListRow
              key={m}
              leading={<Avatar id={avatarOf(m)} size={32} />}
              title={`${name(m)}${shared?.host === m ? ' · host' : ''}`}
              subtitle={
                p
                  ? `${formatUsd(p.usdValue)} in ${p.token}`
                  : `Collects in round ${i + 1} · ${shortDay(roundDueDate(circle, i + 1))}`
              }
              right={
                collector ? (
                  <Pill label="Collects" tint={colors.accent} />
                ) : p ? (
                  <Pill label="Paid" tint={colors.green} icon="check" />
                ) : waiting || info.stage === 'not_started' ? undefined : (
                  <Pill label="Unpaid" tint={colors.muted} />
                )
              }
              onPress={p ? () => Linking.openURL(explorerTxUrl(p.signature, circle.network)) : undefined}
              chevron={false}
            />
          )
        })}
        <ListRow
          icon="refresh"
          title={refreshing ? 'Checking the chain…' : 'Refresh from chain'}
          loading={refreshing}
          onPress={refreshAll}
          chevron={false}
        />
      </ListSection>

      {/* Payout so far */}
      {!waiting ? (
        <Card>
          <Row>
            <H2>Payout so far</H2>
            <Muted>{market.isFetching ? 'pricing…' : 'live'}</Muted>
          </Row>
          <Row style={{ justifyContent: 'flex-start', alignItems: 'baseline', gap: space.sm }}>
            <H1>{formatUsd(summary.contributedUsd)}</H1>
            <Muted>of {formatUsd(summary.targetUsd)}</Muted>
          </Row>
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
          {summary.byToken.length ? (
            <>
              <Divider />
              <Muted>By token</Muted>
            </>
          ) : null}
          {summary.byToken.map((t) => (
            <Row key={t.token}>
              <Body>{formatTokenAmount(Number(formatUnits(t.amountRaw, t.decimals)), t.token)}</Body>
              <Muted>
                {formatUsd(t.usdAtPayment)} paid{t.usdNow !== null ? ` · ${formatUsd(t.usdNow)} now` : ''}
              </Muted>
            </Row>
          ))}
          {summary.byMember.length ? (
            <>
              <Divider />
              <Muted>By member</Muted>
            </>
          ) : null}
          {summary.byMember.map((m) => (
            <View key={m.member} style={{ gap: 2 }}>
              <Row>
                <Body>{name(m.member)}</Body>
                <Body style={{ fontVariant: ['tabular-nums'] }}>{formatUsd(m.usdAtPayment)}</Body>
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
      ) : null}

      {/* Schedule */}
      <ListSection title="Payout schedule">
        {circle.members.map((_, i) => {
          const r = i + 1
          const who = recipientForRound(circle, r)
          const done = (payments.data ?? []).filter((p) => p.round === r).length
          const now = r === round && info.stage === 'active'
          return (
            <ListRow
              key={r}
              leading={<Avatar id={avatarOf(who)} size={28} />}
              title={`${r}. ${name(who)}`}
              subtitle={`${shortDay(roundDueDate(circle, r))} · ${done}/${circle.members.length - 1} paid`}
              right={now ? <Pill label="Now" tint={colors.accent} /> : undefined}
            />
          )
        })}
      </ListSection>

      {/* Prediction rounds use the mainnet escrow */}
      {test ? (
        <ListSection title="Prediction rounds">
          <ListRow
            icon="info"
            title="Available on Main network"
            subtitle="Prediction rounds stake real USDC through the mainnet escrow."
            tint={colors.muted}
          />
        </ListSection>
      ) : (
        <PredictionRounds circleId={circle.id} me={me} name={name} />
      )}

      {/* Activity */}
      {shared?.activity.length ? (
        <ListSection title="Activity">
          {[...shared.activity]
            .reverse()
            .slice(0, 8)
            .map((a, i) => (
              <ListRow
                key={`${a.t}-${i}`}
                leading={<Avatar id={avatarOf(a.who)} size={28} />}
                title={activityLine(a, name)}
                value={new Date(a.t).toDateString().slice(4, 10)}
              />
            ))}
        </ListSection>
      ) : null}

      {/* Invite */}
      <ListSection title="Invite">
        <View style={{ alignItems: 'center', gap: space.md, padding: space.lg }}>
          <Muted style={{ textAlign: 'center' }}>
            Friends scan this in Orbit and tap Join. Everyone in the Circle sees them join.
          </Muted>
          <View style={{ backgroundColor: '#fff', padding: 12, borderRadius: 12 }}>
            <QRCode value={inviteUrl} size={200} ecl="M" />
          </View>
        </View>
        <ListRow
          icon="share"
          title="Share invite link"
          onPress={() => Share.share({ message: `Join my Orbit Circle "${circle.name}": ${shareUrl}` })}
          chevron={false}
        />
        <ListRow
          icon="copy"
          title="Copy invite link"
          onPress={async () => {
            await Clipboard.setStringAsync(shareUrl)
            Alert.alert('Copied', 'Invite link copied')
          }}
          chevron={false}
        />
        {iHost ? (
          <ListRow
            icon="plus"
            title="Add a member by address"
            onPress={() => setShowAdd((v) => !v)}
            chevron={!showAdd}
          />
        ) : null}
      </ListSection>

      {iHost && showAdd ? (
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

      {/* Danger zone */}
      <ListSection footer="Removes the Circle from this phone only. Payments on chain are unaffected.">
        <ListRow icon="trash" title="Remove from this phone" destructive onPress={confirmRemove} chevron={false} />
      </ListSection>

      <Attribution />
    </Screen>
  )
}
