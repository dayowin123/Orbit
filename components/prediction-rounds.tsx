import { useEffect, useState } from 'react'
import { Alert, Linking, Pressable, StyleSheet, View } from 'react-native'
import { Body, Button, Card, Chip, Divider, ErrorText, Field, H2, Label, Muted, Row, Segmented } from '@/components/ui'
import { Icon } from '@/components/icon'
import { finishedRounds, HISTORY_PREVIEW, historyRow, liveRounds, visibleHistory } from '@/lib/predict-history'
import { colors, space } from '@/constants/theme'
import { useLivePrice } from '@/services/hooks'
import { LiveRoundCard } from '@/components/live-round-card'
import { coinsOf, usePredConfig, usePredRounds, useStake } from '@/services/predict'
import { shortAddress } from '@/lib/address'
import { explorerTxUrl } from '@/lib/config'
import { formatUsd } from '@/lib/pricing'
import {
  DEFAULT_PRED_COIN,
  ENTRY_MARGIN_S,
  clockTime,
  entryOpen,
  OpenRoundExists,
  openRoundOf,
  soloNotice,
  entryStake,
  formatStake,
  PRED_ASSETS,
  PRED_COINS,
  PRED_DURATIONS,
  PredAsset,
  PredCoin,
  PredDurationId,
  PredRound,
  roundCoin,
  roundPot,
  stakeToRaw,
  timeLeft,
} from '@/lib/predict'
import { useSettings } from '@/components/settings-provider'
import { BRAND } from '@/lib/brand'

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

function parseGuess(text: string): number {
  const v = Number(text.replace(/[$,\s]/g, ''))
  if (!(v > 0) || !Number.isFinite(v)) throw new Error('Enter your price guess in dollars')
  return v
}

/** Stake form: guess + stake in the round's coin (SOL by default). Used for a new round and for joining one. */
function StakeForm({
  coingeckoId,
  label,
  coin,
  submitLabel,
  onSubmit,
  closed,
  initialGuess,
}: {
  coingeckoId: string
  label: string
  coin: PredCoin
  submitLabel: string
  onSubmit: (guess: number, amountRaw: bigint) => Promise<void>
  closed?: boolean
  initialGuess?: string
}) {
  const live = useLivePrice(coingeckoId)
  const [guess, setGuess] = useState(initialGuess && Number(initialGuess) > 0 ? initialGuess : '')
  const [stake, setStake] = useState(coin === 'sol' ? '0.05' : '5')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const submit = async () => {
    setError(null)
    setBusy(true)
    try {
      await onSubmit(parseGuess(guess), stakeToRaw(stake, coin))
      setGuess('')
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <View style={{ gap: space.sm }}>
      <Muted>
        {label} now: {live.data?.price != null ? formatUsd(live.data.price) : '…'} (CoinGecko)
      </Muted>
      <Field
        label={`Your ${label} price guess (USD)`}
        value={guess}
        onChangeText={setGuess}
        keyboardType="decimal-pad"
        placeholder={live.data?.price != null ? String(Math.round(live.data.price * 100) / 100) : '0.00'}
      />
      <Field
        label={`Your stake (${PRED_COINS[coin].label})`}
        value={stake}
        onChangeText={setStake}
        keyboardType="decimal-pad"
        placeholder={coin === 'sol' ? '0.05' : '5'}
      />
      <Muted>Paid with Phantom. The winner is paid in {PRED_COINS[coin].label}.</Muted>
      {error ? <ErrorText error={error} /> : null}
      <Button title={closed ? 'Entries closed' : submitLabel} onPress={submit} loading={busy} disabled={closed} />
    </View>
  )
}

/** The running round as one card: asset, countdown, pot, players, guesses and Join. */
function LiveRound({
  round,
  me,
  name,
  now,
  onJoin,
  autoJoin,
  initialGuess,
}: {
  round: PredRound
  me: string | null
  name: (a: string) => string
  now: number
  onJoin: (r: PredRound, guess: number, amountRaw: bigint) => Promise<void>
  autoJoin?: boolean
  initialGuess?: string
}) {
  const [joining, setJoining] = useState(!!autoJoin)
  const asset = PRED_ASSETS[round.asset]
  const live = useLivePrice(round.coingeckoId)
  const price = live.data?.price ?? null
  const ranked = [...round.entries].sort((a, b) =>
    price == null ? 0 : Math.abs(a.guess - price) - Math.abs(b.guess - price),
  )
  const joined = !!me && round.entries.some((e) => e.player === me)
  const coin = roundCoin(round)
  const canEnter = round.status === 'open' && entryOpen(round.lock, now)
  const closeAt = round.lock - ENTRY_MARGIN_S
  const players = round.entries.length
  const statusText = canEnter
    ? `Join before ${clockTime(closeAt)}`
    : round.status === 'settling'
      ? players < 2
        ? 'Ended with one player. Returning the stake.'
        : 'Ended. Paying the winner.'
      : `Guesses closed. Ends in ${timeLeft(round.end, now)}`
  const solo = soloNotice(round, now)
  return (
    <Card style={{ borderColor: BRAND.blue, borderWidth: 1, gap: space.md }}>
      <Row>
        <View style={{ flexShrink: 1 }}>
          <H2>{asset.label} round</H2>
          <Muted style={canEnter ? { color: colors.text } : undefined}>{statusText}</Muted>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Body style={{ fontWeight: '600' }}>{formatStake(roundPot(round), coin)}</Body>
          <Muted>
            {players} player{players === 1 ? '' : 's'}
          </Muted>
        </View>
      </Row>
      <LiveRoundCard round={round} fallbackPrice={price} nameOf={name} bare />
      {solo ? <Muted style={{ color: colors.amber }}>{solo}</Muted> : null}
      {ranked.length ? (
        <View>
          {ranked.map((e, i) => (
            <View key={e.signature}>
              {i ? <Divider /> : null}
              <Row style={{ paddingVertical: 8 }}>
                <Body style={{ flex: 1, fontWeight: i === 0 && price != null ? '600' : '400' }} numberOfLines={1}>
                  {e.player === me ? 'You' : name(e.player)}
                </Body>
                <Body>{formatUsd(e.guess)}</Body>
                <Muted style={{ width: 92, textAlign: 'right' }}>{formatStake(entryStake(e), coin)}</Muted>
              </Row>
            </View>
          ))}
        </View>
      ) : null}
      {canEnter && joined ? <Muted>You are in. Closest guess takes the pot.</Muted> : null}
      {canEnter && !joined ? (
        joining ? (
          <StakeForm
            coingeckoId={round.coingeckoId}
            label={asset.label}
            coin={coin}
            closed={!canEnter}
            initialGuess={initialGuess}
            submitLabel={`Stake and join · ${timeLeft(closeAt, now)} left`}
            onSubmit={async (g, raw) => {
              await onJoin(round, g, raw)
              setJoining(false)
            }}
          />
        ) : (
          <Button title={`Join · ${timeLeft(closeAt, now)} left`} onPress={() => setJoining(true)} />
        )
      ) : null}
    </Card>
  )
}

const TONE = { win: colors.green, refund: colors.muted, other: colors.text } as const

/** One finished round: a single line, tap for guesses, final price and the explorer link. */
function HistoryLine({
  round,
  me,
  name,
  open,
  onToggle,
  first,
}: {
  round: PredRound
  me: string | null
  name: (a: string) => string
  open: boolean
  onToggle: () => void
  first: boolean
}) {
  const row = historyRow(round, me, name)
  return (
    <View>
      {first ? null : <Divider />}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${row.asset} ${row.when} ${row.result}`}
        onPress={onToggle}
        style={({ pressed }) => [pr.line, pressed && { opacity: 0.7 }]}
      >
        <Body style={{ fontWeight: '600', width: 44 }}>{row.asset}</Body>
        <Muted style={{ flex: 1 }} numberOfLines={1}>
          {row.when}
        </Muted>
        <Body style={{ color: TONE[row.tone], fontWeight: row.tone === 'win' ? '600' : '400' }} numberOfLines={1}>
          {row.result}
        </Body>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} size={16} color={colors.faint} />
      </Pressable>
      {open ? (
        <View style={pr.details}>
          {row.finalPrice ? <Muted>{row.finalPrice} (CoinGecko)</Muted> : null}
          {row.note ? <Muted>{row.note}</Muted> : null}
          {row.guesses.map((g) => (
            <Row key={g.name + g.guess} style={{ paddingVertical: 2 }}>
              <Body style={{ flex: 1, fontWeight: g.won ? '600' : '400' }} numberOfLines={1}>
                {g.name}
                {g.won ? ' · winner' : ''}
              </Body>
              <Body>{g.guess}</Body>
              <Muted style={{ width: 92, textAlign: 'right' }}>{g.stake}</Muted>
            </Row>
          ))}
          {row.signature ? (
            <Muted style={{ color: colors.accent }} onPress={() => Linking.openURL(explorerTxUrl(row.signature!))}>
              {row.tone === 'refund' ? 'View refund on explorer' : 'View payout on explorer'}
            </Muted>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

/**
 * Prediction rounds inside a Circle: stake USDC on where SOL or BTC will be when the timer ends.
 * Closest guess wins the whole prize (all the stakes), paid automatically from the Teza8 escrow at the CoinGecko price.
 */
export function PredictionRounds({
  circleId,
  me,
  name,
  focusRound,
  prefill,
}: {
  circleId: string
  me: string | null
  name: (a: string) => string
  /** Round to open (from a "New prediction" alert). */
  focusRound?: string
  /** From Ask: start a round, or join the open one, with these details filled in. */
  prefill?: { action: 'new' | 'join'; asset?: PredAsset; duration?: string; guess?: string }
}) {
  const cfg = usePredConfig()
  const enabled = !!cfg.data?.enabled
  const rounds = usePredRounds(circleId, enabled)
  const stake = useStake()
  const now = useNow()
  const open = openRoundOf(rounds.data, now)
  const [creatingRaw, setCreating] = useState(prefill?.action === 'new')
  // One open round per Circle: while one takes entries, Start is hidden and everyone joins it.
  const creating = creatingRaw && !open
  const [asset, setAsset] = useState<PredAsset>(prefill?.asset ?? 'btc')
  const [duration, setDuration] = useState<PredDurationId>(
    (PRED_DURATIONS.find((d) => d.id === prefill?.duration)?.id as PredDurationId | undefined) ?? '15m',
  )
  const coins = coinsOf(cfg.data)
  const [coinPick, setCoin] = useState<PredCoin>(DEFAULT_PRED_COIN)
  const coin = coins.includes(coinPick) ? coinPick : coins[0]
  const { settings } = useSettings()
  const base = settings.proxyUrl.replace(/\/+$/, '')

  const done = (sig: string, solo: boolean) =>
    Alert.alert(
      'Stake sent',
      solo
        ? 'You are in. Waiting for others to join, a solo round returns your stake. Your Circle gets a notification to join.'
        : 'You are in. Closest guess takes the pot when the timer ends.',
      [{ text: 'View', onPress: () => Linking.openURL(explorerTxUrl(sig)) }, { text: 'OK' }],
    )
  const running = liveRounds(rounds.data)
  const finished = finishedRounds(rounds.data)
  const [showAll, setShowAll] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(
    focusRound && finished.some((r) => r.id === focusRound) ? focusRound : null,
  )
  const history = visibleHistory(finished, showAll, focusRound)
  const join = async (round: PredRound, guess: number, amountRaw: bigint) => {
    const res = await stake(
      cfg.data!,
      { kind: 'join', roundId: round.id, guess, amountRaw, coin: roundCoin(round), lock: round.lock },
      base,
    )
    done(res.signature, round.entries.length < 1)
  }

  return (
    <View style={{ gap: space.sm }}>
      <View style={{ gap: 2 }}>
        <H2>Predict</H2>
        <Muted>Guess where SOL or BTC lands. Closest guess takes the pot.</Muted>
      </View>
      {enabled && !creating && !open ? (
        <Button title="Start a round" icon="plus" onPress={() => setCreating(true)} />
      ) : null}
      {open && creatingRaw ? (
        <Muted style={{ color: colors.text }}>A round is already open in this Circle, so join that one below.</Muted>
      ) : null}
      {cfg.isLoading ? <Muted>Loading…</Muted> : null}
      {cfg.data && !enabled ? <Muted>Prediction rounds are not switched on for this server yet.</Muted> : null}
      {cfg.error ? <ErrorText error={cfg.error} /> : null}

      {creating && cfg.data ? (
        <Card>
          <Segmented
            options={[
              { value: 'btc', label: 'BTC' },
              { value: 'sol', label: 'SOL' },
            ]}
            value={asset}
            onChange={setAsset}
          />
          {coins.length > 1 ? (
            <Segmented
              options={coins.map((c) => ({ value: c, label: `Stake in ${PRED_COINS[c].label}` }))}
              value={coin}
              onChange={setCoin}
            />
          ) : null}
          <Row style={{ justifyContent: 'flex-start', gap: space.xs, flexWrap: 'wrap' }}>
            {PRED_DURATIONS.map((d) => (
              <Chip key={d.id} label={d.label} active={duration === d.id} onPress={() => setDuration(d.id)} />
            ))}
          </Row>
          <Muted>
            Guesses close halfway through ({Math.round(PRED_DURATIONS.find((x) => x.id === duration)!.seconds / 120)}{' '}
            min here), so nobody can wait for the answer. Your Circle gets a notification to join.
          </Muted>
          <StakeForm
            key={coin}
            coingeckoId={PRED_ASSETS[asset].coingeckoId}
            label={PRED_ASSETS[asset].label}
            coin={coin}
            submitLabel="Stake and start round"
            initialGuess={prefill?.action === 'new' ? prefill.guess : undefined}
            onSubmit={async (guess, amountRaw) => {
              const d = PRED_DURATIONS.find((x) => x.id === duration)!
              try {
                const r = await stake(
                  cfg.data!,
                  {
                    kind: 'new',
                    circleId,
                    asset,
                    durationS: d.seconds,
                    guess,
                    amountRaw,
                    coin,
                  },
                  base,
                )
                setCreating(false)
                done(r.signature, true)
              } catch (e) {
                if (e instanceof OpenRoundExists) {
                  // Someone started one a moment ago: nothing was sent, join theirs instead.
                  rounds.refetch()
                  setCreating(false)
                  Alert.alert(
                    'A round just started',
                    'Someone in this Circle started a round a moment ago. Join it below.',
                  )
                  return
                }
                throw e
              }
            }}
          />
          <Button title="Cancel" variant="ghost" onPress={() => setCreating(false)} />
        </Card>
      ) : null}

      {running.map((r) => {
        const target = r.id === (focusRound ?? open?.id) || r.id === open?.id
        return (
          <LiveRound
            key={r.id}
            round={r}
            me={me}
            name={(a) => name(a) || shortAddress(a)}
            now={now}
            autoJoin={target && r.id === open?.id && !!prefill}
            initialGuess={target ? prefill?.guess : undefined}
            onJoin={join}
          />
        )
      })}

      {finished.length ? (
        <View style={{ gap: space.sm, marginTop: space.sm }}>
          <Row>
            <Label>History</Label>
            {finished.length > HISTORY_PREVIEW ? (
              <Muted onPress={() => setShowAll(!showAll)}>
                {showAll ? 'Show less' : `Show all (${finished.length})`}
              </Muted>
            ) : null}
          </Row>
          <Card style={{ paddingVertical: space.xs, gap: 0 }}>
            {history.map((r, i) => (
              <HistoryLine
                key={r.id}
                round={r}
                me={me}
                name={(a) => name(a) || shortAddress(a)}
                open={expanded === r.id}
                onToggle={() => setExpanded(expanded === r.id ? null : r.id)}
                first={i === 0}
              />
            ))}
          </Card>
        </View>
      ) : null}
      {enabled && rounds.data && !rounds.data.length && !creating ? (
        <Muted>No rounds yet. Start one and your Circle gets a notification.</Muted>
      ) : null}
      {rounds.error ? <ErrorText error={rounds.error} /> : null}
    </View>
  )
}

const pr = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 12, minHeight: 48 },
  details: { gap: 6, paddingBottom: space.md, paddingLeft: 44 + space.sm },
})
