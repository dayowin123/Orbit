import { useEffect, useRef, useState } from 'react'
import type { HostInstance } from 'react-native'
import { View } from 'react-native'
import Svg, { Circle, Line, Rect, Text as SvgText } from 'react-native-svg'
import { colors, fonts, radius, space } from '@/constants/theme'
import { countdown, upDownSplit } from '@/lib/live'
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

/**
 * Phantom-style "Up or Down" card for a live prediction round: coin, live price with rolling
 * digits, a line that runs forward in time with a pulsing glowing end dot and gradient fill (green
 * at or above the start price, with a green candle; red below), a dashed target line at the round's start price, a countdown to the end and the
 * Up / Down split of the stakes. Live prices come from a free exchange ticker while the card is
 * on screen; `fallbackPrice` (CoinGecko) is shown if that feed is down.
 */
export function LiveRoundCard({ round, fallbackPrice }: { round: PredRound; fallbackPrice: number | null }) {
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
  const split = upDownSplit(round.entries, target)

  if (!running) return null
  return (
    <View
      ref={ref}
      collapsable={false}
      style={{
        gap: space.sm,
        padding: space.md,
        borderRadius: radius.md,
        backgroundColor: colors.cardAlt,
        borderWidth: 0.5,
        borderColor: colors.border,
      }}
    >
      <Row>
        <Row style={{ gap: space.sm, justifyContent: 'flex-start', flexShrink: 1 }}>
          <CoinBadge asset={round.asset} />
          <Text style={{ fontWeight: '600' }}>{label} Up or Down</Text>
        </Row>
        <View
          accessibilityLabel={`Ends in ${countdown(round.end, now)}`}
          style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: colors.card }}
        >
          <Text style={{ fontSize: 13, fontVariant: ['tabular-nums'], fontWeight: '600' }}>
            {countdown(round.end, now)}
          </Text>
        </View>
      </Row>

      <View style={{ gap: 2 }}>
        {live != null ? <RollingPrice text={formatUsd(live)} size={26} /> : <Muted>Loading price…</Muted>}
        {diff != null && target != null ? (
          <Row style={{ justifyContent: 'flex-start', gap: 6 }}>
            <Candle up={up} />
            <Text style={{ fontSize: 13, color: up ? colors.green : colors.red, fontVariant: ['tabular-nums'] }}>
              {up ? '+' : '−'}
              {formatUsd(Math.abs(diff))} ({((Math.abs(diff) / target) * 100).toFixed(2)}%) vs start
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
          height={140}
          active={onScreen}
        />
      </View>

      {split ? (
        <View style={{ gap: 6 }}>
          <Row>
            <Text style={{ color: colors.green, fontWeight: '600', fontSize: 13 }}>Up {split.up}%</Text>
            <Text style={{ color: colors.red, fontWeight: '600', fontSize: 13 }}>Down {split.down}%</Text>
          </Row>
          <View style={{ flexDirection: 'row', height: 4, borderRadius: 2, overflow: 'hidden', gap: 2 }}>
            <View style={{ flex: split.up || 0.0001, backgroundColor: colors.green }} />
            <View style={{ flex: split.down || 0.0001, backgroundColor: colors.red }} />
          </View>
        </View>
      ) : null}
      <Muted style={{ fontSize: 11 }}>
        {failing || !ticks.length ? 'Price: CoinGecko' : 'Live price: Coinbase'} · settles at the CoinGecko price
      </Muted>
    </View>
  )
}
