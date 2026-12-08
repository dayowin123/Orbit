import Svg, { Circle, Ellipse, Path } from 'react-native-svg'

/** The Orbit mark (same drawing as the app icon): a planet, its ring and a gold moon. */
export function OrbitLogo({ size = 32, background = true }: { size?: number; background?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Orbit">
      {background ? <Circle cx={50} cy={50} r={50} fill="#0B0F19" /> : null}
      {/* back half of the ring */}
      <Path d="M20 50 A30 12.5 0 0 1 80 50" stroke="#7B61FF" strokeWidth={4.5} fill="none" />
      <Circle cx={50} cy={50} r={13} fill="#F0F3FF" />
      {/* front half of the ring passes over the planet */}
      <Path d="M20 50 A30 12.5 0 0 0 80 50" stroke="#7B61FF" strokeWidth={4.5} fill="none" />
      <Ellipse cx={74.5} cy={42.5} rx={5} ry={5} fill="#FBBF24" />
    </Svg>
  )
}
