/** Teza8 brand constants shared by the in-app logo and the home-screen widget. */
export const BRAND = {
  name: 'Teza8',
  tagline: 'Save together. Track the market.',
  blue: '#4F7CFF',
  violet: '#7B61FF',
  green: '#2EBD6B',
  offWhite: '#F0F3FF',
  indigo: '#3A33B8',
} as const

/**
 * Geometry of the mark in a 100x100 box, measured from the app icon: the top and bottom rings of
 * the white 8, and a violet copy offset to the right behind it.
 */
export const TEZA8_MARK = {
  rings: [
    { cx: 46, cy: 32.5, r: 11.6 },
    { cx: 44.5, cy: 60.5, r: 15.6 },
  ],
  offset: 7.5,
  stroke: 4.4,
  white: '#FFFFFF',
  violet: '#9480FC',
  /** Colour of the thin gap between the white 8 and the violet 8 (the tile's mid tone). */
  knockout: '#3F37C2',
  gradient: ['#0E1068', '#4A3ED0', '#7560FF'],
} as const

/** The mark as a standalone SVG string (the widget draws SVG strings). */
export function teza8LogoSvg(): string {
  const M = TEZA8_MARK
  const ring = (cx: number, cy: number, r: number, stroke: string, w: number) =>
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${stroke}" stroke-width="${w}"/>`
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">' +
    '<defs><linearGradient id="g" x1="0" y1="1" x2="1" y2="0">' +
    `<stop offset="0" stop-color="${M.gradient[0]}"/><stop offset="0.5" stop-color="${M.gradient[1]}"/>` +
    `<stop offset="1" stop-color="${M.gradient[2]}"/></linearGradient></defs>` +
    '<rect x="0" y="0" width="100" height="100" rx="24" fill="url(#g)"/>' +
    M.rings.map((r) => ring(r.cx + M.offset, r.cy, r.r, M.violet, M.stroke)).join('') +
    M.rings.map((r) => ring(r.cx, r.cy, r.r, M.knockout, M.stroke + 4)).join('') +
    M.rings.map((r) => ring(r.cx, r.cy, r.r, M.white, M.stroke)).join('') +
    '</svg>'
  )
}
