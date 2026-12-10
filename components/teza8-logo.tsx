import Svg, { Circle, Defs, G, LinearGradient, Rect, Stop } from 'react-native-svg'
import { Text } from 'react-native'
import { fonts } from '@/constants/theme'
import { BRAND, TEZA8_MARK } from '@/lib/brand'

const M = TEZA8_MARK

/**
 * The Teza8 mark (same drawing as the app icon): a white 8 made of two rings with a violet 8
 * offset behind it, on the indigo-to-violet gradient tile. `background={false}` draws the mark
 * alone; the gap between the white and violet 8s is then cut with a thin dark outline.
 */
export function Teza8Logo({ size = 32, background = true }: { size?: number; background?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Teza8">
      <Defs>
        <LinearGradient id="tz8bg" x1="0" y1="1" x2="1" y2="0">
          <Stop offset="0" stopColor={M.gradient[0]} />
          <Stop offset="0.5" stopColor={M.gradient[1]} />
          <Stop offset="1" stopColor={M.gradient[2]} />
        </LinearGradient>
      </Defs>
      {background ? <Rect x={0} y={0} width={100} height={100} rx={24} fill="url(#tz8bg)" /> : null}
      <G fill="none">
        {M.rings.map((r, i) => (
          <Circle key={`v${i}`} cx={r.cx + M.offset} cy={r.cy} r={r.r} stroke={M.violet} strokeWidth={M.stroke} />
        ))}
        {M.rings.map((r, i) => (
          <Circle
            key={`k${i}`}
            cx={r.cx}
            cy={r.cy}
            r={r.r}
            stroke={background ? M.knockout : 'transparent'}
            strokeWidth={M.stroke + 4}
          />
        ))}
        {M.rings.map((r, i) => (
          <Circle key={`w${i}`} cx={r.cx} cy={r.cy} r={r.r} stroke={M.white} strokeWidth={M.stroke} />
        ))}
      </G>
    </Svg>
  )
}

/** "Teza8" wordmark with the 8 in brand violet. */
export function Teza8Wordmark({ size = 22 }: { size?: number }) {
  return (
    <Text
      accessibilityLabel="Teza8"
      style={{
        fontFamily: fonts.bold,
        fontSize: size,
        lineHeight: size * 1.2,
        color: BRAND.offWhite,
        letterSpacing: -0.3,
      }}
    >
      Teza<Text style={{ color: BRAND.violet }}>8</Text>
    </Text>
  )
}
