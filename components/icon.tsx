import Svg, { Circle, Line, Path, Polygon, Polyline, Rect } from 'react-native-svg'
import { ColorValue } from 'react-native'

/**
 * One line-icon set for the whole app, drawn with react-native-svg (no icon font, nothing to load).
 * 24x24 grid, 1.75 stroke, round caps. Shapes follow the Feather icon set (MIT).
 */
type El =
  | ['path', string]
  | ['circle', number, number, number]
  | ['line', number, number, number, number]
  | ['polyline', string]
  | ['polygon', string]
  | ['rect', number, number, number, number, number]

const ICONS = {
  home: [['path', 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z']],
  discover: [
    ['circle', 12, 12, 9],
    ['polygon', '15.5 8.5 13.6 13.6 8.5 15.5 10.4 10.4 15.5 8.5'],
  ],
  circles: [
    ['circle', 9, 8, 3.5],
    ['path', 'M2.5 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1'],
    ['path', 'M16 4.6a3.5 3.5 0 0 1 0 6.8'],
    ['path', 'M18.5 14.2a5 5 0 0 1 3 4.6V20'],
  ],
  wallet: [
    ['rect', 3, 6, 18, 14, 2.5],
    ['path', 'M16 6V4.5A1.5 1.5 0 0 0 14.2 3L5 5.2A2.5 2.5 0 0 0 3 7.6'],
    ['path', 'M21 11h-4a2 2 0 0 0 0 4h4'],
  ],
  ask: [
    [
      'path',
      'M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z',
    ],
  ],
  settings: [
    ['line', 4, 21, 4, 14],
    ['line', 4, 10, 4, 3],
    ['line', 12, 21, 12, 12],
    ['line', 12, 8, 12, 3],
    ['line', 20, 21, 20, 16],
    ['line', 20, 12, 20, 3],
    ['line', 1.5, 14, 6.5, 14],
    ['line', 9.5, 8, 14.5, 8],
    ['line', 17.5, 16, 22.5, 16],
  ],
  mic: [
    ['rect', 9, 2.5, 6, 12, 3],
    ['path', 'M19 10.5v1a7 7 0 0 1-14 0v-1'],
    ['line', 12, 18.5, 12, 22],
  ],
  stop: [['rect', 7, 7, 10, 10, 2]],
  send: [
    ['line', 12, 19, 12, 5],
    ['polyline', '5 12 12 5 19 12'],
  ],
  swap: [
    ['path', 'M7 4v16'],
    ['polyline', '3 8 7 4 11 8'],
    ['path', 'M17 20V4'],
    ['polyline', '21 16 17 20 13 16'],
  ],
  chevronRight: [['polyline', '9 18 15 12 9 6']],
  globe: [
    ['circle', 12, 12, 10],
    ['line', 2, 12, 22, 12],
    ['path', 'M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z'],
  ],
  droplet: [['path', 'M12 2.7l5.7 5.6a8 8 0 1 1-11.3 0z']],
  calendar: [
    ['rect', 3, 4, 18, 18, 2],
    ['line', 16, 2, 16, 6],
    ['line', 8, 2, 8, 6],
    ['line', 3, 10, 21, 10],
  ],
  chevronUp: [['polyline', '18 15 12 9 6 15']],
  chevronDown: [['polyline', '6 9 12 15 18 9']],
  copy: [
    ['rect', 9, 9, 12, 12, 2],
    ['path', 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1'],
  ],
  close: [
    ['line', 18, 6, 6, 18],
    ['line', 6, 6, 18, 18],
  ],
  plus: [
    ['line', 12, 5, 12, 19],
    ['line', 5, 12, 19, 12],
  ],
  scan: [
    ['path', 'M3 7V5a2 2 0 0 1 2-2h2'],
    ['path', 'M17 3h2a2 2 0 0 1 2 2v2'],
    ['path', 'M21 17v2a2 2 0 0 1-2 2h-2'],
    ['path', 'M7 21H5a2 2 0 0 1-2-2v-2'],
    ['line', 7, 12, 17, 12],
  ],
  search: [
    ['circle', 11, 11, 7.5],
    ['line', 20.5, 20.5, 16.4, 16.4],
  ],
  check: [['polyline', '20 6 9 17 4 12']],
  calculator: [
    ['rect', 4.5, 2.5, 15, 19, 2.5],
    ['rect', 8, 6, 8, 3.5, 1],
    ['line', 8.5, 13.5, 8.6, 13.5],
    ['line', 12, 13.5, 12.1, 13.5],
    ['line', 15.5, 13.5, 15.6, 13.5],
    ['line', 8.5, 17.5, 8.6, 17.5],
    ['line', 12, 17.5, 12.1, 17.5],
    ['line', 15.5, 17.5, 15.6, 17.5],
  ],
  user: [
    ['circle', 12, 8, 4],
    ['path', 'M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1'],
  ],
  bell: [
    ['path', 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9'],
    ['path', 'M13.7 21a2 2 0 0 1-3.4 0'],
  ],
  alert: [
    ['circle', 12, 12, 9.5],
    ['line', 12, 7.5, 12, 12.5],
    ['line', 12, 16.2, 12.01, 16.2],
  ],
  refresh: [
    ['polyline', '23 4 23 10 17 10'],
    ['polyline', '1 20 1 14 7 14'],
    ['path', 'M3.5 9a9 9 0 0 1 14.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15'],
  ],
  logout: [
    ['path', 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4'],
    ['polyline', '16 17 21 12 16 7'],
    ['line', 21, 12, 9, 12],
  ],
  shield: [['path', 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z']],
  external: [
    ['path', 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'],
    ['polyline', '15 3 21 3 21 9'],
    ['line', 10, 14, 21, 3],
  ],
  trash: [
    ['polyline', '3 6 5 6 21 6'],
    ['path', 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'],
  ],
  share: [
    ['path', 'M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7'],
    ['polyline', '16 6 12 2 8 6'],
    ['line', 12, 2, 12, 15],
  ],
  grid: [
    ['rect', 3, 3, 7.5, 7.5, 1.5],
    ['rect', 13.5, 3, 7.5, 7.5, 1.5],
    ['rect', 3, 13.5, 7.5, 7.5, 1.5],
    ['rect', 13.5, 13.5, 7.5, 7.5, 1.5],
  ],
  server: [
    ['rect', 3, 3, 18, 7.5, 2],
    ['rect', 3, 13.5, 18, 7.5, 2],
    ['line', 7, 6.75, 7.01, 6.75],
    ['line', 7, 17.25, 7.01, 17.25],
  ],
  info: [
    ['circle', 12, 12, 9],
    ['line', 12, 16, 12, 11.5],
    ['line', 12, 8, 12.01, 8],
  ],
  volume: [
    ['polygon', '11 5 6 9 3 9 3 15 6 15 11 19 11 5'],
    ['path', 'M15.5 8.5a5 5 0 0 1 0 7'],
    ['path', 'M18.5 5.5a9 9 0 0 1 0 13'],
  ],
  code: [
    ['polyline', '16 18 22 12 16 6'],
    ['polyline', '8 6 2 12 8 18'],
  ],
} satisfies Record<string, El[]>

export type IconName = keyof typeof ICONS
export const ICON_NAMES = Object.keys(ICONS) as IconName[]

export function Icon({
  name,
  size = 22,
  color = '#ECEDEF',
  strokeWidth = 1.75,
}: {
  name: IconName
  size?: number
  color?: ColorValue
  strokeWidth?: number
}) {
  const common = {
    stroke: color as string,
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {(ICONS[name] as El[]).map((el, i) => {
        switch (el[0]) {
          case 'path':
            return <Path key={i} d={el[1]} {...common} />
          case 'circle':
            return <Circle key={i} cx={el[1]} cy={el[2]} r={el[3]} {...common} />
          case 'line':
            return <Line key={i} x1={el[1]} y1={el[2]} x2={el[3]} y2={el[4]} {...common} />
          case 'polyline':
            return <Polyline key={i} points={el[1]} {...common} />
          case 'polygon':
            return <Polygon key={i} points={el[1]} {...common} />
          case 'rect':
            return <Rect key={i} x={el[1]} y={el[2]} width={el[3]} height={el[4]} rx={el[5]} {...common} />
          default:
            return null
        }
      })}
    </Svg>
  )
}
