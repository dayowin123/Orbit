import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect } from 'react'
import { Alert, Linking, Share, View } from 'react-native'
import QRCode from 'react-native-qrcode-svg'
import * as Clipboard from 'expo-clipboard'
import { Attribution, Body, Button, Card, H1, H2, Muted, Row, Screen } from '@/components/ui'
import { Avatar } from '@/components/avatar'
import { Icon } from '@/components/icon'
import { PredictionRounds } from '@/components/prediction-rounds'
import { useProfile } from '@/services/profile'
import { colors, space } from '@/constants/theme'
import {
  useCirclePayments,
  useCircles,
  useLabels,
  useMarket,
  usePriceHistories,
  useWalletAddress,
} from '@/services/hooks'
import { removeCircle } from '@/services/storage'
import { roundStatus } from '@/lib/chain/payments'
import { checkQuotedPrice, potSummary } from '@/lib/circle/ledger'
import { currentRound, potUsd, recipientForRound, roundDueDate, totalRounds } from '@/lib/circle/rounds'
import { buildInviteUrl } from '@/lib/circle/invite'
import { formatTokenAmount, formatUsd } from '@/lib/pricing'
import { formatUnits } from '@/lib/quote'
import { shortAddress } from '@/lib/address'
import { explorerTxUrl } from '@/lib/config'
import { getPayToken, tokensFor } from '@/lib/tokens'

export default function CircleScreen() {
  const { id, share } = useLocalSearchParams<{ id: string; share?: string }>()
  const router = useRouter()
  const { circles, refresh } = useCircles()
  const { labels } = useLabels()
  const me = useWalletAddress()
  const circle = circles.find((c) => c.id === id)
  const market = useMarket()
  const profile = useProfile()
  const payments = useCirclePayments(circle)
  const histories = usePriceHistories(
    (payments.data ?? []).map((p) => getPayToken(p.token)?.coingeckoId).filter((x): x is string => !!x),
  )

  useEffect(() => {
    if (share && circle) Alert.alert('Circle created', 'Share the QR code or link so members can join.')
  }, [share, circle])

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
  const name = (a: string) => (a === me ? 'You' : (labels[a] ?? shortAddress(a)))
  // The user's own avatar next to their name; other members get a neutral placeholder.
  const mark = (address: string) =>
    address === me ? (
      <Avatar id={profile.avatar} size={22} />
    ) : (
      <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: colors.cardAlt }} />
    )
  const pot = potUsd(circle)
  const summary = potSummary(status.paid, pot, market.data ?? null)
  const priceCheckOf = (p: (typeof status.paid)[number]) =>
    checkQuotedPrice(p.priceUsd, p.quotedAt, histories[getPayToken(p.token)?.coingeckoId ?? ''])
  const drift =
    summary.currentUsd !== null && summary.contributedUsd > 0 ? summary.currentUsd - summary.contributedUsd : null
  const iOwe = !!me && info.stage !== 'completed' && status.unpaid.includes(me)
  const inviteUrl = buildInviteUrl(circle)

  return (
    <Screen>
      <H1>{circle.name}</H1>
      <Muted>
        {formatUsd(circle.amountUsd)} {circle.cadence === 'weekly' ? 'weekly' : 'every 2 weeks'} ·{' '}
        {circle.members.length} members · Solana mainnet
      </Muted>
      <Muted>
        Pay in{' '}
        {tokensFor()
          .map((t) => t.symbol)
          .join(', ')}{' '}
        at the live CoinGecko price.
      </Muted>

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
        <Body>Pot this round: {formatUsd(pot)}</Body>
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
          <H2>Pot value · round {round}</H2>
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
        <Button title="Refresh from chain" variant="secondary" onPress={() => payments.refetch()} />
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

      <Card style={{ alignItems: 'center' }}>
        <H2>Invite members</H2>
        <Muted>Members scan this in Orbit to add the Circle. The QR holds the full Circle: no server needed.</Muted>
        <View style={{ backgroundColor: '#fff', padding: 12, borderRadius: 12, marginVertical: space.sm }}>
          <QRCode value={inviteUrl} size={220} ecl="M" />
        </View>
        <Row style={{ gap: space.sm }}>
          <Button
            title="Share link"
            icon="share"
            variant="secondary"
            onPress={() => Share.share({ message: `Join my Orbit Circle "${circle.name}": ${inviteUrl}` })}
          />
          <Button
            title="Copy"
            icon="copy"
            variant="secondary"
            onPress={async () => {
              await Clipboard.setStringAsync(inviteUrl)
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
