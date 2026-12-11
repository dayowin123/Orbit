import { StyleSheet, View } from 'react-native'
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg'
import { BRAND } from '@/lib/brand'

/**
 * The faint light at the top of every screen: a blue wash (about 12%) up-left and a violet one
 * (about 8%) up-right, fading to nothing. Static (no motion), drawn behind the content, never
 * catches touches.
 */
export function TopGlow({ height = 420 }: { height?: number }) {
  return (
    <View pointerEvents="none" style={[styles.wrap, { height, top: -150 }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id="tgBlue" cx="30%" cy="40%" r="58%" fx="30%" fy="40%">
            <Stop offset="0" stopColor={BRAND.blue} stopOpacity={0.12} />
            <Stop offset="1" stopColor={BRAND.blue} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="tgViolet" cx="85%" cy="30%" r="52%" fx="85%" fy="30%">
            <Stop offset="0" stopColor={BRAND.violet} stopOpacity={0.08} />
            <Stop offset="1" stopColor={BRAND.violet} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#tgBlue)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#tgViolet)" />
      </Svg>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: -80, right: -80 },
})
