/**
 * Teza8 design tokens. One accent colour; green and red are used only for price changes
 * (and paid / failed states). Dark neutral greys so the app reads as a finance tool; every screen
 * carries one faint blue/violet glow at the top (components/top-glow.tsx).
 */
export const colors = {
  bg: '#0B0B0E',
  card: '#16171C',
  cardAlt: '#1E1F25',
  border: '#24252C',
  text: '#ECEDEF',
  muted: '#8C9099',
  faint: '#5C616B',
  accent: '#4F7CFF',
  accentSoft: '#18233F',
  onAccent: '#FFFFFF',
  green: '#2EBD6B',
  red: '#EF5350',
  amber: '#E0A33B',
} as const

/** 4-pt spacing scale. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const

export const radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const

/**
 * Bundled Inter (SIL OFL, assets/fonts). Android ignores fontWeight for custom fonts, so each weight
 * is its own family; components/ui.tsx maps fontWeight to these names. The names are the file names,
 * which is how the expo-font config plugin and the widget plugin register them on Android.
 */
export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const

export function fontForWeight(weight: string | number | undefined): string {
  switch (String(weight ?? '400')) {
    case '500':
      return fonts.medium
    case '600':
      return fonts.semibold
    case '700':
    case '800':
    case '900':
    case 'bold':
      return fonts.bold
    default:
      return fonts.regular
  }
}

export const type = {
  display: { fontSize: 34, lineHeight: 40, fontFamily: fonts.semibold, letterSpacing: -0.6 },
  h1: { fontSize: 26, lineHeight: 32, fontFamily: fonts.semibold, letterSpacing: -0.4 },
  h2: { fontSize: 17, lineHeight: 22, fontFamily: fonts.semibold, letterSpacing: -0.1 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: fonts.regular },
  small: { fontSize: 13, lineHeight: 18, fontFamily: fonts.regular },
  label: { fontSize: 12, lineHeight: 16, fontFamily: fonts.medium, letterSpacing: 0.4 },
} as const
