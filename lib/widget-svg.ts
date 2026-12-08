/**
 * SVG strings for the home-screen widget (drawn natively by react-native-android-widget's
 * SvgWidget). Pure functions, unit-tested.
 */

/** Keeps at most `n` evenly spaced points (always the last one). */
export function downsample(values: number[], n = 48): number[] {
  const v = values.filter((x) => Number.isFinite(x))
  if (v.length <= n) return v
  const out: number[] = []
  for (let i = 0; i < n; i++) out.push(v[Math.round((i * (v.length - 1)) / (n - 1))])
  return out
}

const fmt = (x: number) => (Math.round(x * 10) / 10).toString()

/** Price line with a soft gradient fill underneath and a dot on the latest price. */
export function sparklineSvg(values: number[], width: number, height: number, color: string): string {
  const v = values.filter((x) => Number.isFinite(x))
  if (v.length < 2) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><line x1="0" y1="${height / 2}" x2="${width}" y2="${height / 2}" stroke="${color}" stroke-opacity="0.35" stroke-width="1.5" stroke-dasharray="4 4"/></svg>`
  }
  const pad = 4
  const min = Math.min(...v)
  const max = Math.max(...v)
  const span = max - min || 1
  const x = (i: number) => pad + (i * (width - pad * 2)) / (v.length - 1)
  const y = (p: number) => pad + (1 - (p - min) / span) * (height - pad * 2)
  const pts = v.map((p, i) => `${fmt(x(i))},${fmt(y(p))}`)
  const line = `M${pts.join(' L')}`
  const area = `${line} L${fmt(x(v.length - 1))},${height} L${fmt(x(0))},${height} Z`
  const lx = fmt(x(v.length - 1))
  const ly = fmt(y(v[v.length - 1]))
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity="0.35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>` +
    `<path d="${area}" fill="url(#g)"/>` +
    `<path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` +
    `<circle cx="${lx}" cy="${ly}" r="3" fill="${color}"/>` +
    `</svg>`
  )
}

/** Rounded progress bar (0..1). */
export function progressSvg(fraction: number, width: number, height: number, color: string, track: string): string {
  const f = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0))
  const r = height / 2
  const w = f > 0 ? Math.max(height, f * width) : 0
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect x="0" y="0" width="${width}" height="${height}" rx="${r}" fill="${track}"/>` +
    (w ? `<rect x="0" y="0" width="${fmt(w)}" height="${height}" rx="${r}" fill="${color}"/>` : '') +
    `</svg>`
  )
}

/** The Orbit mark (planet, ring, gold moon), same drawing as components/orbit-logo.tsx. */
export const ORBIT_LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">' +
  '<circle cx="50" cy="50" r="50" fill="#161B2B"/>' +
  '<path d="M20 50 A30 12.5 0 0 1 80 50" stroke="#7B61FF" stroke-width="4.5" fill="none"/>' +
  '<circle cx="50" cy="50" r="13" fill="#F0F3FF"/>' +
  '<path d="M20 50 A30 12.5 0 0 0 80 50" stroke="#7B61FF" stroke-width="4.5" fill="none"/>' +
  '<circle cx="74.5" cy="42.5" r="5" fill="#FBBF24"/>' +
  '</svg>'
