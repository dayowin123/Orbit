import { useEffect, useRef, useState } from 'react'
import type { HostInstance } from 'react-native'
import { View } from 'react-native'
import Svg, { Circle, Line, Rect, Text as SvgText } from 'react-native-svg'
import { colors, fonts, radius, space } from '@/constants/theme'
import { countdown, GuessMarker, ringProgress } from '@/lib/live'
import { PRED_ASSETS, PredRound } from '@/lib/predict'
import { formatUsd } from '@/lib/pricing'
import { useLiveTicks, useOnScreen, useRoundStartPrice } from '@/services/live-price'
import { LiveRoundChart } from './live-chart'
import { RollingPrice } from './rolling-price'
import { Muted, Row, Text } from './ui'

const COIN_BADGE: Record<string, { bg: string; glyph: string }> = {
  btc: { bg: '#F7931A', glyph: '₿' },
  sol: { bg: '#7B61FF', glyph: '◎' },
}

function CoinBadge({ asset, size = 28 }: { asset: string; size?: number }) {
  const b = COIN_BADGE[asset] ?? { bg: colors.accent, glyph: asset.slice(0, 1).toUpperCase() }
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28" accessibilityElementsHidden>
      <Circle cx={14} cy={14} r={14} fill={b.bg} />
      <SvgText x={14} y={19} fontSize={15} fontFamily={fonts.bold} fill="#FFFFFF" textAnchor="middle">
        {b.glyph}
      </SvgText>
    </Svg>
  )
}

/**
 * Direction candle: green bullish candle (body above, close over open) at or above the start
 * price, red bearish candle below it.
 */
function Candle({ up, size = 16 }: { up: boolean; size?: number }) {
  const c = up ? colors.green : colors.red
  return (
    <Svg
      width={size * 0.625}
      height={size}
      viewBox="0 0 10 16"
      accessibilityLabel={up ? 'Bullish, above start' : 'Bearish, below start'}
    >
      <Line x1={5} y1={0.5} x2={5} y2={15.5} stroke={c} strokeWidth={1.4} strokeLinecap="round" />
      <Rect x={1.5} y={up ? 3 : 5} width={7} height={8} rx={1.4} fill={c} />
    </Svg>
  )
}

/** Ticks once a second for the countdown (only while mounted). */
function useClock(ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

/** Countdown ring: the arc empties as the entry cutoff (then the end) approaches. */
function CountdownRing({
  progress,
  label,
  caption,
  size = 64,
}: {
  progress: number
  label: string
  caption: string
  size?: number
}) {
  const r = size / 2 - 4
  const c = 2 * Math.PI * r
  const urgent = progress < 0.15
  return (
    <View
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
      accessibilityLabel={`${caption} ${label}`}
    >
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.border} strokeWidth={3} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={urgent ? colors.amber : colors.accent}
          strokeWidth={3}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${c} ${c}`}
          strokeDashoffset={c * (1 - progress)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <Text style={{ fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{label}</Text>
      <Text style={{ fontSize: 9, color: colors.muted }}>{caption}</Text>
    </View>
  )
}

/**
 * Live price view for a prediction round: a big live price ticking in the centre, a glowing line
 * climbing and falling with every tick (Coinbase, CoinGecko as fallback), a dashed line for each
 * member's guess, and a countdown ring to the entry cutoff (then to the end). Calm colours, no
 * multipliers or cash-out: closest guess wins at the CoinGecko price.
 */
export function LiveRoundCard({
  round,
  fallbackPrice,
  nameOf = (a) => a.slice(0, 4),
  bare,
}: {
  round: PredRound
  fallbackPrice: number | null
  nameOf?: (a: string) => string
  /** Drawn inside another card: no box of its own. */
  bare?: boolean
}) {
  const ref = useRef<HostInstance>(null)
  const [width, setWidth] = useState(0)
  const running = round.status === 'open' || round.status === 'locked'
  const onScreen = useOnScreen(ref, running)
  const { ticks, failing } = useLiveTicks(round.coingeckoId, onScreen)
  const start = useRoundStartPrice(round.coingeckoId, round.createdAt, running)
  const now = useClock()

  const label = PRED_ASSETS[round.asset]?.label ?? round.asset.toUpperCase()
  const live = !failing && ticks.length ? ticks[ticks.length - 1].v : fallbackPrice
  const target = start.data ?? null
  const diff = live != null && target != null ? live - target : null
  const up = diff == null || diff >= 0
  const open = now / 1000 < round.lock
  const markers: GuessMarker[] = round.entries.map((e) => ({ value: e.guess, label: nameOf(e.player) }))

  if (!running) return null
  return (
    <View
      ref={ref}
      collapsable={false}
      style={
        bare
          ? { gap: space.sm }
          : {
              gap: space.sm,
              padding: space.md,
              borderRadius: radius.md,
              backgroundColor: colors.cardAlt,
              borderWidth: 0.5,
              borderColor: colors.border,
            }
      }
    >
      <Row>
        <Row style={{ gap: space.sm, justifyContent: 'flex-start', flexShrink: 1 }}>
          <CoinBadge asset={round.asset} />
          <View>
            <Text style={{ fontWeight: '600' }}>{label} live price</Text>
            <Muted style={{ fontSize: 12 }}>{open ? 'Entries open' : 'Entries closed'}</Muted>
          </View>
        </Row>
        <CountdownRing
          progress={open ? ringProgress(round.createdAt, round.lock, now) : ringProgress(round.lock, round.end, now)}
          label={countdown(open ? round.lock : round.end, now)}
          caption={open ? 'to close' : 'to end'}
        />
      </Row>

      <View style={{ alignItems: 'center', gap: 2 }}>
        {live != null ? <RollingPrice text={formatUsd(live)} size={40} weight="bold" /> : <Muted>Loading price…</Muted>}
        {diff != null && target != null ? (
          <Row style={{ justifyContent: 'center', gap: 6 }}>
            <Candle up={up} />
            <Text style={{ fontSize: 13, color: up ? colors.green : colors.red, fontVariant: ['tabular-nums'] }}>
              {up ? '+' : '−'}
              {formatUsd(Math.abs(diff))} ({((Math.abs(diff) / target) * 100).toFixed(2)}%) since start
            </Text>
          </Row>
        ) : null}
      </View>

      <View onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
        <LiveRoundChart
          ticks={ticks}
          fallback={live}
          target={target}
          targetLabel={target != null ? `Start ${formatUsd(target)}` : undefined}
          width={width}
          height={170}
          active={onScreen}
          markers={markers}
        />
      </View>
      <Muted style={{ fontSize: 11 }}>
        {failing || !ticks.length ? 'Price: CoinGecko' : 'Live price: Coinbase'} · dashed lines are guesses · settles at
        the CoinGecko price
      </Muted>
    </View>
  )
}
