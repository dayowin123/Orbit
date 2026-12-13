import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, Linking, Pressable, Share, StyleSheet, View } from 'react-native'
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
  H2,
  ListRow,
  ListSection,
  Muted,
  Pill,
  ProgressBar,
  Row,
  Screen,
  Text,
  Label,
  Segmented,
} from '@/components/ui'
import { Avatar } from '@/components/avatar'
import { LivelyAvatar } from '@/components/motion'
import { Icon } from '@/components/icon'
import { PredictionRounds } from '@/components/prediction-rounds'
import { PredictionBanner } from '@/components/prediction-banner'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { isRoundPaid } from '@/lib/circle/paid-marks'
import { useProfile } from '@/services/profile'
import { useSettings } from '@/components/settings-provider'
import { colors, space } from '@/constants/theme'
import {
  useCircleMeta,
  useCirclePayments,
  useCircles,
  useLabels,
  useMarket,
  usePaidMarks,
  usePriceHistories,
  useWalletAddress,
} from '@/services/hooks'
import { setLabel, upsertCircle } from '@/services/storage'
import { deleteCircleOnPhone, publishCircle, syncCircles } from '@/services/circle-sync'
import { expectScan } from '@/services/scan-bus'
import { activityLine } from '@/lib/circle/sync'
import { avatarForAddress } from '@/lib/avatars'
import { roundStatus } from '@/lib/chain/payments'
import { checkQuotedPrice, potSummary } from '@/lib/circle/ledger'
import { amountForRound, currentRound, potUsd, recipientForRound, roundDueDate, totalRounds } from '@/lib/circle/rounds'
import { nowAction, usdCents } from '@/lib/circle/now'
import { membersLine, shortDay } from '@/lib/circle/summary'
import { safeInviteLinks } from '@/lib/circle/invite'
import { formatTokenAmount, formatUsd } from '@/lib/pricing'
import { formatUnits } from '@/lib/quote'
import { isValidAddress, shortAddress } from '@/lib/address'
import { DEFAULT_PROXY_URL, explorerTxUrl } from '@/lib/config'
import { getPayToken } from '@/lib/tokens'
import { friendlyError } from '@/lib/net-errors'

export default function CircleScreen() {
  const params = useLocalSearchParams<{
    id: string
    share?: string
    tab?: string
    round?: string
    pact?: string
    pa?: string
    pd?: string
    pg?: string
  }>()
  const { id, share } = params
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
  const [showAdd, setShowAdd] = useState(false)
  const wantsPredict = params.tab === 'predict' || !!params.pact
  const [picked, setTab] = useState<'members' | 'schedule' | 'payments' | 'predict' | null>(null)
  // A prediction alert or Ask can open this screen again with ?tab=predict: switch to it.
  const paramKey = `${params.tab ?? ''}|${params.round ?? ''}|${params.pact ?? ''}`
  const [seenKey, setSeenKey] = useState(paramKey)
  if (seenKey !== paramKey) {
    setSeenKey(paramKey)
    setTab(null)
  }
  const tab = picked ?? (wantsPredict ? 'predict' : 'members')
  const marks = usePaidMarks()
  const [askDelete, setAskDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [inviteOpen, setShowInvite] = useState<boolean | null>(null)
  const [showActivity, setShowActivity] = useState(false)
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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/circles'))}
          hitSlop={8}
          style={c.back}
        >
          <Icon name="chevronLeft" size={20} color={colors.text} />
        </Pressable>
        <H2>Circle not found</H2>
        <Muted>It may have been deleted from this phone. Join again from the invite to bring it back.</Muted>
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
        `${newName.trim() || shortAddress(a)} will see this Circle in Teza8 and get a notification.`,
      )
    } catch (e) {
      setAddError(friendlyError(e))
    } finally {
      setAddBusy(false)
    }
  }

  const confirmRemove = () => setAskDelete(true)
  // Deleting opens no wallet: the tombstone is kept on this phone and on the Circle hub.
  const doDelete = async () => {
    setDeleting(true)
    try {
      await deleteCircleOnPhone(circle.id, { address: me })
    } finally {
      setDeleting(false)
      setAskDelete(false)
    }
    refresh()
    refreshMeta()
    if (router.canGoBack()) router.back()
    else router.replace('/circles')
  }

  const shareUsd = amountForRound(circle, round)
  const pot = potUsd(circle, round)
  const summary = potSummary(status.paid, pot, market.data ?? null)
  const priceCheckOf = (p: (typeof status.paid)[number]) =>
    checkQuotedPrice(p.priceUsd, p.quotedAt, histories[getPayToken(p.token)?.coingeckoId ?? ''])
  const drift =
    summary.currentUsd !== null && summary.contributedUsd > 0 ? summary.currentUsd - summary.contributedUsd : null
  const owed = status.paid.length + status.unpaid.length
  const links = safeInviteLinks(circle, settings.proxyUrl || DEFAULT_PROXY_URL)
  const paidBy = new Map(status.paid.map((p) => [p.payer, p]))
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/circles'))
  const paidCount = status.paid.length
  const rawNow = nowAction(circle, payments.data, me, (a) => (a === me ? 'you' : name(a)))
  // Paid moments ago on this phone: the chain read has not caught up yet.
  const nowCard =
    rawNow.kind === 'pay' && me && isRoundPaid(circle.id, rawNow.round, me, payments.data, marks)
      ? { ...rawNow, kind: 'paid' as const, title: 'Paid. Confirming on chain', detail: rawNow.detail, chip: 'Paid' }
      : rawNow
  const lastEdit = shared?.activity.filter((x) => x.kind === 'edit').pop()
  const showInvite = inviteOpen ?? waiting
  const shareInvite = () =>
    links ? Share.share({ message: `Join my Teza8 Circle "${circle.name}": ${links.share}` }) : undefined
  const pay = () =>
    router.push({ pathname: '/confirm', params: { kind: 'contribute', circleId: circle.id, round: String(round) } })

  return (
    <Screen>
      {/* Header: back, name, members · cadence */}
      <Row style={{ justifyContent: 'flex-start', gap: space.md }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={goBack} hitSlop={8} style={c.back}>
          <Icon name="chevronLeft" size={20} color={colors.text} />
        </Pressable>
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={{ fontSize: 18, fontWeight: '600' }} numberOfLines={1}>
            {circle.name}
          </Text>
          <Muted>{membersLine(circle)}</Muted>
        </View>
        {iHost ? <Pill label="Host" tint={colors.muted} /> : null}
      </Row>

      {/* Now: the one next action */}
      <Card style={[c.now, nowCard.kind === 'pay' && { borderColor: colors.accent }]}>
        <Label>Now</Label>
        <Text style={c.nowTitle}>{nowCard.title}</Text>
        {nowCard.detail ? <Muted>{nowCard.detail}</Muted> : null}
        {nowCard.kind === 'pay' ? (
          <Button title={`Pay ${usdCents(shareUsd)}`} style={{ minHeight: 50, marginTop: 4 }} onPress={pay} />
        ) : nowCard.kind === 'invite' && links ? (
          <Button title="Share invite" icon="share" variant="secondary" onPress={shareInvite} />
        ) : null}
      </Card>

      {!iHost && lastEdit && shared!.syncedAt - lastEdit.t < 7 * 86_400_000 ? (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 }}>
          <Icon name="info" size={15} color={colors.accent} />
          <Muted style={{ flex: 1 }}>Updated by the host on {new Date(lastEdit.t).toDateString().slice(4, 10)}</Muted>
        </Card>
      ) : null}

      {/* Three facts */}
      <Row style={{ gap: space.sm, alignItems: 'stretch' }}>
        <Card style={c.tile}>
          <Label>Share</Label>
          <Text style={c.tileValue}>{shareUsd > 0 ? usdCents(shareUsd) : 'Not set'}</Text>
        </Card>
        <Card style={c.tile}>
          <Label>Pot</Label>
          <Text style={c.tileValue}>{shareUsd > 0 ? usdCents(summary.contributedUsd) : '—'}</Text>
          {!waiting && info.stage === 'active' && shareUsd > 0 ? (
            <ProgressBar
              value={owed ? paidCount / owed : 0}
              tint={owed > 0 && paidCount === owed ? colors.green : colors.accent}
            />
          ) : null}
        </Card>
        <Card style={c.tile}>
          <Label>Round</Label>
          <Text style={c.tileValue}>
            {info.stage === 'not_started'
              ? shortDay(info.dueDate)
              : info.stage === 'completed'
                ? 'Done'
                : `${round}/${rounds}`}
          </Text>
        </Card>
      </Row>

      {tab !== 'predict' ? (
        <PredictionBanner circles={circles} me={me} circleId={circle.id} onOpen={() => setTab('predict')} />
      ) : null}

      <Segmented
        options={[
          { value: 'members', label: 'Members' },
          { value: 'schedule', label: 'Schedule' },
          { value: 'payments', label: 'Payments' },
          { value: 'predict', label: 'Predict' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'members' ? (
        <Card style={{ gap: 0 }}>
          <Row style={{ marginBottom: 4 }}>
            <H2>Members</H2>
            <Muted>
              {payments.isFetching && !payments.data
                ? 'checking…'
                : waiting || info.stage !== 'active'
                  ? `${circle.members.length} in`
                  : `${paidCount} of ${owed} paid`}
            </Muted>
          </Row>
          {circle.members.map((m, i) => {
            const p = paidBy.get(m)
            const collector = m === info.recipient && info.stage !== 'completed'
            const showStatus = !waiting && info.stage === 'active'
            return (
              <Pressable
                key={m}
                accessibilityRole={p ? 'link' : undefined}
                disabled={!p}
                onPress={p ? () => Linking.openURL(explorerTxUrl(p.signature)) : undefined}
                style={[c.member, i > 0 && c.memberDivider]}
              >
                <LivelyAvatar id={avatarOf(m)} size={32} subtle index={i} />
                <View style={{ flex: 1, gap: 1 }}>
                  <Body numberOfLines={1}>
                    {m === me ? `${profile.name || 'You'} (you)` : name(m)}
                    {shared?.host === m ? ' · host' : ''}
                  </Body>
                  <Muted numberOfLines={1}>
                    {p
                      ? `${formatUsd(p.usdValue)} in ${p.token}`
                      : `Collects round ${i + 1} · ${shortDay(roundDueDate(circle, i + 1))}`}
                  </Muted>
                </View>
                {collector ? (
                  <Pill label="Collects" tint={colors.accent} />
                ) : !showStatus || shareUsd <= 0 ? null : p ? (
                  <Pill label="Paid" tint={colors.green} icon="check" />
                ) : (
                  <Pill label="Waiting" tint={colors.amber} />
                )}
              </Pressable>
            )
          })}
          <Pressable
            accessibilityRole="button"
            onPress={refreshAll}
            disabled={refreshing}
            style={[c.member, c.memberDivider, { justifyContent: 'center' }]}
          >
            <Icon name="refresh" size={16} color={colors.accent} />
            <Text style={{ fontSize: 13, color: colors.accent, fontWeight: '500' }}>
              {refreshing ? 'Checking the chain…' : 'Refresh from chain'}
            </Text>
          </Pressable>
          <Muted style={{ fontSize: 12, marginTop: 4 }}>
            {payments.error && !payments.data
              ? 'Can’t reach the Solana network right now. Retrying…'
              : checkedAt
                ? `Checked on chain at ${checkedAt.toLocaleTimeString()}`
                : 'Paid status is read from Solana. Tap a paid member to see the transaction.'}
          </Muted>
        </Card>
      ) : null}

      {tab === 'schedule' ? (
        <ListSection title="Payout schedule">
          {circle.members.map((_, i) => {
            const r = i + 1
            const who = recipientForRound(circle, r)
            const done = (payments.data ?? []).filter((p) => p.round === r).length
            const current = r === round && info.stage === 'active'
            return (
              <ListRow
                key={r}
                leading={<Avatar id={avatarOf(who)} size={28} />}
                title={`${r}. ${name(who)}`}
                subtitle={`${shortDay(roundDueDate(circle, r))} · ${formatUsd(amountForRound(circle, r))} share · ${done}/${circle.members.length - 1} paid`}
                right={current ? <Pill label="Now" tint={colors.accent} /> : undefined}
              />
            )
          })}
        </ListSection>
      ) : null}

      {tab === 'payments' ? (
        waiting ? (
          <Card>
            <Muted>Payments show here once members join.</Muted>
          </Card>
        ) : (
          <Card>
            <Row>
              <H2>This round</H2>
              <Muted>{market.isFetching ? 'pricing…' : 'live'}</Muted>
            </Row>
            <Muted>Credited in dollars at the moment each member paid, checked against CoinGecko.</Muted>
            {summary.currentUsd !== null && summary.contributedUsd > 0 && drift !== null && Math.abs(drift) >= 0.01 ? (
              <Muted>
                Worth {formatUsd(summary.currentUsd)} now{' '}
                <Text style={{ fontSize: 13, color: drift >= 0 ? colors.green : colors.red }}>
                  ({drift >= 0 ? '+' : ''}
                  {formatUsd(drift)} since paid)
                </Text>
              </Muted>
            ) : null}
            {summary.byToken.length ? (
              <>
                <Divider />
                <Muted>By coin</Muted>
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
            {!summary.byMember.length ? <Muted>No payments yet this round.</Muted> : null}
          </Card>
        )
      ) : null}

      {tab === 'predict' ? (
        <PredictionRounds
          circleId={circle.id}
          me={me}
          name={name}
          focusRound={params.round}
          prefill={
            params.pact === 'new' || params.pact === 'join'
              ? {
                  action: params.pact,
                  asset: params.pa === 'sol' || params.pa === 'btc' ? params.pa : undefined,
                  duration: params.pd,
                  guess: params.pg,
                }
              : undefined
          }
        />
      ) : null}

      {/* Invite (open by default while waiting for members) */}
      <Collapsible title="Invite" open={showInvite} onToggle={() => setShowInvite(!showInvite)}>
        {links ? (
          <>
            <View style={{ alignItems: 'center', gap: space.md, padding: space.lg }}>
              <Muted style={{ textAlign: 'center' }}>Friends scan this in Teza8 and tap Join.</Muted>
              <View style={{ backgroundColor: '#fff', padding: 12, borderRadius: 12 }}>
                <QRCode value={links.invite} size={200} ecl="M" />
              </View>
            </View>
            <ListRow icon="share" title="Share invite link" onPress={shareInvite} chevron={false} />
            <ListRow
              icon="copy"
              title="Copy invite link"
              onPress={async () => {
                await Clipboard.setStringAsync(links.share)
                Alert.alert('Copied', 'Invite link copied')
              }}
              chevron={false}
            />
          </>
        ) : (
          <View style={{ padding: space.lg }}>
            <Muted>This Circle has no dollar share set, so it can’t be shared with an invite.</Muted>
          </View>
        )}
        {iHost ? (
          <ListRow
            icon="plus"
            title="Add a member by address"
            onPress={() => setShowAdd((v) => !v)}
            chevron={!showAdd}
          />
        ) : null}
      </Collapsible>

      {iHost && showAdd ? (
        <Card>
          <H2>Add a member</H2>
          <Muted>They get a notification in Teza8 and the Circle shows on their phone.</Muted>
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
        <Collapsible title="Activity" open={showActivity} onToggle={() => setShowActivity((v) => !v)}>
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
        </Collapsible>
      ) : null}

      <ListSection footer="Deletes the Circle from this phone for good. Other members keep it, and payments on chain are unaffected.">
        {iHost ? (
          <ListRow
            icon="edit"
            title="Edit Circle"
            subtitle="Name, share, schedule, members"
            onPress={() => router.push({ pathname: '/circle/edit', params: { id: circle.id } })}
          />
        ) : null}
        <ListRow icon="trash" title="Delete Circle" destructive onPress={confirmRemove} chevron={false} />
      </ListSection>
      <ConfirmDialog
        visible={askDelete}
        title="Delete this Circle?"
        message="It is removed from your Circles and stays gone, even after clearing app data. Payments already on chain are not affected. To see it again, join from an invite."
        confirmLabel="Delete"
        destructive
        busy={deleting}
        onConfirm={doDelete}
        onCancel={() => setAskDelete(false)}
      />

      <Attribution />
    </Screen>
  )
}

/** A section that folds away: title row with a chevron, content only when open. */
function Collapsible({
  title,
  open,
  onToggle,
  children,
}: {
  title: string
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  return (
    <Card style={{ padding: 0, gap: 0 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: space.lg }}
      >
        <H2>{title}</H2>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} size={18} color={colors.muted} />
      </Pressable>
      {open ? <View>{children}</View> : null}
    </Card>
  )
}

const c = StyleSheet.create({
  now: { gap: 6, padding: space.lg, borderWidth: 1, borderColor: colors.border },
  nowTitle: { fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.3 },
  back: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  big: { fontSize: 36, lineHeight: 42, fontWeight: '700', letterSpacing: -0.8, fontVariant: ['tabular-nums'] },
  target: { fontSize: 18, fontWeight: '600', color: colors.muted, fontVariant: ['tabular-nums'] },
  tile: { flex: 1, gap: 4, padding: 14 },
  tileValue: { fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  member: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10 },
  memberDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
})
