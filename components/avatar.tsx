import { useId } from 'react'
import { View } from 'react-native'
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from 'react-native-svg'
import { avatarSpec } from '@/lib/avatars'
import { colors } from '@/constants/theme'

/** One of Orbit's 30 bundled profile pictures, drawn as vector shapes inside a circle. */
export function Avatar({ id, size = 40, selected }: { id: number; size?: number; selected?: boolean }) {
  const spec = avatarSpec(id)
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const frame = `frame${uid}`
  const disc = `disc${uid}`
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: selected ? 2 : 0,
        borderColor: colors.accent,
        padding: selected ? 2 : 0,
      }}
      accessibilityRole="image"
      accessibilityLabel={`Avatar ${id + 1}`}
    >
      <Svg width="100%" height="100%" viewBox="0 0 64 64">
        <Defs>
          <ClipPath id={frame}>
            <Circle cx={32} cy={32} r={32} />
          </ClipPath>
          {spec.clip ? (
            <ClipPath id={disc}>
              <Circle cx={spec.clip.cx} cy={spec.clip.cy} r={spec.clip.r} />
            </ClipPath>
          ) : null}
        </Defs>
        <G clipPath={`url(#${frame})`}>
          <Rect x={0} y={0} width={64} height={64} fill={spec.bg} />
          {spec.shapes.map((s, i) => {
            if (s.t === 'rect')
              return (
                <Rect
                  key={i}
                  x={s.x}
                  y={s.y}
                  width={s.w}
                  height={s.h}
                  rx={s.rx}
                  fill={s.fill}
                  clipPath={s.clip && spec.clip ? `url(#${disc})` : undefined}
                />
              )
            if (s.t === 'circle')
              return (
                <Circle
                  key={i}
                  cx={s.cx}
                  cy={s.cy}
                  r={s.r}
                  fill={s.fill}
                  opacity={s.opacity}
                  clipPath={s.clip && spec.clip ? `url(#${disc})` : undefined}
                />
              )
            return (
              <Path
                key={i}
                d={s.d}
                stroke={s.stroke}
                strokeWidth={s.width}
                strokeLinecap="round"
                fill="none"
                transform={`rotate(${s.rotate} 32 33)`}
              />
            )
          })}
        </G>
      </Svg>
    </View>
  )
}
