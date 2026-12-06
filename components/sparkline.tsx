import Svg, { Polyline } from 'react-native-svg'
import { View } from 'react-native'
import { colors } from '@/constants/theme'
import { sparkline } from '@/lib/sparkline'

/** Small price line from CoinGecko data. Green when up over the period, red when down. */
export function Sparkline({ values, width = 96, height = 32 }: { values: number[]; width?: number; height?: number }) {
  const s = sparkline(values, width, height)
  if (!s.points) return <View style={{ width, height }} />
  const color = (s.changePct ?? 0) >= 0 ? colors.green : colors.red
  return (
    <Svg width={width} height={height} accessibilityLabel={`Trend ${s.changePct?.toFixed(1) ?? ''}%`}>
      <Polyline
        points={s.points}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </Svg>
  )
}
