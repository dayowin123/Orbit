import { useId, useMemo, useState } from 'react'
import { ActivityIndicator, GestureResponderEvent, View } from 'react-native'
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg'
import { colors } from '@/constants/theme'
import { chartGeometry, nearestIndex, Point } from '@/lib/chart'
import { Muted } from './ui'

/**
 * Line chart of a CoinGecko price series with touch scrubbing. Drag across the chart to read the
 * price and time at any point (reported through onScrub; null when the finger lifts).
 * Colour follows the move over the shown range: green up, red down.
 */
export function PriceChart({
  series,
  height = 200,
  loading,
  onScrub,
}: {
  series: Point[]
  height?: number
  loading?: boolean
  onScrub?: (p: Point | null) => void
}) {
  const fillId = `fill${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const [width, setWidth] = useState(0)
  const [idx, setIdx] = useState<number | null>(null)
  const g = useMemo(() => chartGeometry(series, width, height), [series, width, height])
  const color = (g?.changePct ?? 0) >= 0 ? colors.green : colors.red

  const scrub = (e: GestureResponderEvent) => {
    if (!g) return
    const i = nearestIndex(g.xs, e.nativeEvent.locationX)
    if (i !== idx) {
      setIdx(i)
      onScrub?.(g.points[i])
    }
  }
  const end = () => {
    setIdx(null)
    onScrub?.(null)
  }

  return (
    <View
      style={{ height, width: '100%' }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => !!g}
      onMoveShouldSetResponder={() => !!g}
      onResponderTerminationRequest={() => false}
      onResponderGrant={scrub}
      onResponderMove={scrub}
      onResponderRelease={end}
      onResponderTerminate={end}
      accessibilityLabel={
        g ? `Price chart, ${g.changePct !== null ? `${g.changePct.toFixed(2)}%` : ''} over the range` : 'Price chart'
      }
    >
      {g ? (
        <Svg width={width} height={height}>
          <Defs>
            <LinearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={color} stopOpacity={0.16} />
              <Stop offset="1" stopColor={color} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Path d={g.area} fill={`url(#${fillId})`} />
          <Path d={g.line} stroke={color} strokeWidth={1.75} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          {idx !== null ? (
            <>
              <Line
                x1={g.xs[idx]}
                x2={g.xs[idx]}
                y1={0}
                y2={height}
                stroke={colors.muted}
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              <Circle cx={g.xs[idx]} cy={g.ys[idx]} r={4.5} fill={colors.bg} stroke={color} strokeWidth={2} />
            </>
          ) : (
            <Circle cx={g.xs[g.xs.length - 1]} cy={g.ys[g.ys.length - 1]} r={3} fill={color} />
          )}
        </Svg>
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          {loading ? <ActivityIndicator color={colors.muted} /> : <Muted>No chart data</Muted>}
        </View>
      )}
    </View>
  )
}
