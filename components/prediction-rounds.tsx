import { useEffect, useState } from 'react'
import { Alert, Linking, View } from 'react-native'
import { Body, Button, Card, Chip, Divider, ErrorText, Field, H2, Muted, Row, Segmented } from '@/components/ui'
import { colors, space } from '@/constants/theme'
import { useLivePrice } from '@/services/hooks'
import { LiveRoundCard } from '@/components/live-round-card'
import { coinsOf, usePredConfig, usePredRounds, useStake } from '@/services/predict'
import { shortAddress } from '@/lib/address'
import { explorerTxUrl } from '@/lib/config'
import { formatUsd } from '@/lib/pricing'
import {
  DEFAULT_PRED_COIN,
  entryOpen,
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
}: {
  coingeckoId: string
  label: string
  coin: PredCoin
  submitLabel: string
  onSubmit: (guess: number, amountRaw: bigint) => Promise<void>
  closed?: boolean
}) {
  const live = useLivePrice(coingeckoId)
  const [guess, setGuess] = useState('')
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

function RoundCard({
  round,
  me,
  name,
  now,
  onJoin,
}: {
  round: PredRound
  me: string | null
  name: (a: string) => string
  now: number
  onJoin: (r: PredRound, guess: number, amountRaw: bigint) => Promise<void>
}) {
  const [joining, setJoining] = useState(false)
  const asset = PRED_ASSETS[round.asset]
  const live = useLivePrice(round.status === 'settled' ? null : round.coingeckoId)
  const price = round.settled?.priceUsd ?? live.data?.price ?? null
  const ranked = [...round.entries].sort((a, b) =>
    price == null ? 0 : Math.abs(a.guess - price) - Math.abs(b.guess - price),
  )
  const joined = !!me && round.entries.some((e) => e.player === me)
  const coin = roundCoin(round)
  const canEnter = round.status === 'open' && entryOpen(round.lock, now)
  const statusText =
    round.status === 'open' && canEnter
      ? `Entries close in ${timeLeft(round.lock, now)} · ends in ${timeLeft(round.end, now)}`
      : round.status === 'open'
        ? `Entries closed · ends in ${timeLeft(round.end, now)}`
        : round.status === 'locked'
          ? `Guesses closed · ends in ${timeLeft(round.end, now)}`
          : round.status === 'settling'
            ? 'Ended · paying the winner…'
            : round.settled?.kind === 'refund'
              ? 'Only one player · stake returned'
              : `Settled at ${price != null ? formatUsd(price) : '—'}`
  return (
    <Card>
      <Row>
        <H2>
          {asset.label} · prize {formatStake(roundPot(round), coin)}
        </H2>
        <Muted>{round.entries.length} in</Muted>
      </Row>
      <Muted>{statusText}</Muted>
      <LiveRoundCard round={round} fallbackPrice={live.data?.price ?? null} nameOf={name} />
      {price != null && round.status !== 'settled' ? <Muted>Closest guess leads</Muted> : null}
      {ranked.map((e, i) => {
        const won = round.settled?.winners.includes(e.player)
        return (
          <View key={e.signature}>
            {i ? <Divider /> : null}
            <Row style={{ paddingVertical: 6 }}>
              <Body style={{ flex: 1, fontWeight: won || (i === 0 && price != null) ? '600' : '400' }}>
                {name(e.player)}
                {won ? ' · winner' : ''}
              </Body>
              <Body>{formatUsd(e.guess)}</Body>
              <Muted style={{ width: 92, textAlign: 'right' }}>{formatStake(entryStake(e), coin)}</Muted>
            </Row>
          </View>
        )
      })}
      {round.settled ? (
        <Muted
          style={{ color: colors.accent }}
          onPress={() => Linking.openURL(explorerTxUrl(round.settled!.signature))}
        >
          View payout on explorer
        </Muted>
      ) : null}
      {canEnter && !joined ? (
        joining ? (
          <StakeForm
            coingeckoId={round.coingeckoId}
            label={asset.label}
            coin={coin}
            closed={!canEnter}
            submitLabel="Stake and join"
            onSubmit={async (g, raw) => {
              await onJoin(round, g, raw)
              setJoining(false)
            }}
          />
        ) : (
          <Button title="Join this round" variant="secondary" onPress={() => setJoining(true)} />
        )
      ) : null}
    </Card>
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
}: {
  circleId: string
  me: string | null
  name: (a: string) => string
}) {
  const cfg = usePredConfig()
  const enabled = !!cfg.data?.enabled
  const rounds = usePredRounds(circleId, enabled)
  const stake = useStake()
  const now = useNow()
  const [creating, setCreating] = useState(false)
  const [asset, setAsset] = useState<PredAsset>('btc')
  const [duration, setDuration] = useState<PredDurationId>('1h')
  const coins = coinsOf(cfg.data)
  const [coinPick, setCoin] = useState<PredCoin>(DEFAULT_PRED_COIN)
  const coin = coins.includes(coinPick) ? coinPick : coins[0]
  const { settings } = useSettings()
  const base = settings.proxyUrl.replace(/\/+$/, '')

  const done = (sig: string) =>
    Alert.alert('Stake sent', 'You are in. Closest guess wins the prize when the timer ends.', [
      { text: 'View', onPress: () => Linking.openURL(explorerTxUrl(sig)) },
      { text: 'OK' },
    ])

  return (
    <View style={{ gap: space.sm }}>
      <Row>
        <H2>Prediction rounds</H2>
        {enabled && !creating ? <Muted onPress={() => setCreating(true)}>New round</Muted> : null}
      </Row>
      <Muted>
        Stake SOL or USDC on where SOL or BTC will be. Closest guess takes the whole pot, paid in the same coin at the
        CoinGecko price.
      </Muted>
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
          <Muted>Guesses close halfway through, so nobody can wait for the answer.</Muted>
          <StakeForm
            key={coin}
            coingeckoId={PRED_ASSETS[asset].coingeckoId}
            label={PRED_ASSETS[asset].label}
            coin={coin}
            submitLabel="Stake and start round"
            onSubmit={async (guess, amountRaw) => {
              const d = PRED_DURATIONS.find((x) => x.id === duration)!
              const r = await stake(cfg.data!, {
                kind: 'new',
                circleId,
                asset,
                durationS: d.seconds,
                guess,
                amountRaw,
                coin,
              })
              setCreating(false)
              done(r.signature)
            }}
          />
          <Button title="Cancel" variant="ghost" onPress={() => setCreating(false)} />
        </Card>
      ) : null}

      {(rounds.data ?? []).map((r) => (
        <RoundCard
          key={r.id}
          round={r}
          me={me}
          name={(a) => name(a) || shortAddress(a)}
          now={now}
          onJoin={async (round, guess, amountRaw) => {
            const res = await stake(
              cfg.data!,
              { kind: 'join', roundId: round.id, guess, amountRaw, coin: roundCoin(round), lock: round.lock },
              base,
            )
            done(res.signature)
          }}
        />
      ))}
      {enabled && rounds.data && !rounds.data.length && !creating ? (
        <Muted>No rounds yet. Start one and share it with the Circle.</Muted>
      ) : null}
      {rounds.error ? <ErrorText error={rounds.error} /> : null}
    </View>
  )
}
