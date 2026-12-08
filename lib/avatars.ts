/**
 * Orbit's 30 profile pictures: original, generated on the phone from a fixed seed and a
 * hand-picked palette, so there is no artwork to license and nothing to download.
 *  - 0..14   pixel critters: a mirrored 8x8 creature with eyes, drawn as pixels
 *  - 15..29  planets: a banded orb with a ring and a moon (the Orbit theme)
 * Pure (no React), so the set is unit-tested for determinism and uniqueness.
 * Shapes use a 64x64 canvas; components/avatar.tsx draws them inside a circle.
 */

export const AVATAR_COUNT = 30

export type AvatarShape =
  | { t: 'rect'; x: number; y: number; w: number; h: number; fill: string; rx?: number; clip?: boolean }
  | { t: 'circle'; cx: number; cy: number; r: number; fill: string; clip?: boolean; opacity?: number }
  | { t: 'ring'; d: string; stroke: string; width: number; rotate: number }

export interface AvatarSpec {
  id: number
  kind: 'critter' | 'planet'
  bg: string
  /** Planet disc used to clip bands and spots (planets only). */
  clip: { cx: number; cy: number; r: number } | null
  shapes: AvatarShape[]
}

/** [background, body, shade] */
const CRITTER_PALETTES: [string, string, string][] = [
  ['#1E2A4A', '#7FA7FF', '#5B82E0'],
  ['#2A1E3D', '#C792EA', '#9D6BC9'],
  ['#123A33', '#5FE0B5', '#36B48C'],
  ['#3D2A14', '#FFB547', '#D98B1F'],
  ['#3A1620', '#FF7A8A', '#D9536A'],
  ['#1A3340', '#6CD4FF', '#3FA9D6'],
  ['#2B2B12', '#E3E36A', '#B8B840'],
  ['#2E1A12', '#FF8F5A', '#D66A38'],
  ['#1C1F26', '#E8EAED', '#B9BDC4'],
  ['#14263A', '#9BE15D', '#6DB33A'],
  ['#33152E', '#FF9EDB', '#D872B4'],
  ['#0F2E2E', '#F2C14E', '#C99A2E'],
  ['#241A3A', '#8C7BFF', '#6A58E0'],
  ['#2F2416', '#D9C2A0', '#B39C78'],
  ['#162330', '#FF6B6B', '#D44A4A'],
]

/** [background, planet, band, ring, moon] */
const PLANET_PALETTES: [string, string, string, string, string][] = [
  ['#101B33', '#F5B971', '#E08E4A', '#F7E3C4', '#CDD3E0'],
  ['#1B1030', '#9B7BFF', '#7457E8', '#D9CCFF', '#F2C14E'],
  ['#0E2A25', '#58D6A8', '#2FA77F', '#C8F5E4', '#FFFFFF'],
  ['#2A1012', '#FF7B6B', '#D9503F', '#FFD2C9', '#FFE08A'],
  ['#0D1E2E', '#5AB8FF', '#2F8CD9', '#CBE7FF', '#E8EAED'],
  ['#26200C', '#F2D45C', '#CFAE2E', '#FFF2B8', '#9BE15D'],
  ['#14141C', '#D0D4DC', '#9EA4B0', '#F2F3F5', '#FF9EDB'],
  ['#201030', '#FF8FD0', '#D766A8', '#FFD6EE', '#7FA7FF'],
  ['#0F2420', '#B9E66A', '#86BB3D', '#E8F7C9', '#FFB547'],
  ['#1E1408', '#E0A060', '#B9773A', '#F2D3AE', '#6CD4FF'],
  ['#0B1A2A', '#7CE0E6', '#3FB3BB', '#D4F6F8', '#FF7A8A'],
  ['#2A0F22', '#C46BD6', '#9A45AE', '#EBC9F2', '#5FE0B5'],
  ['#101820', '#F4F5F7', '#C9CED6', '#7FA7FF', '#F5B971'],
  ['#1F0E0E', '#C2574A', '#8A3026', '#F0B7A8', '#E3E36A'],
  ['#0E1630', '#4D6BFE', '#2A3FD1', '#B3C1FF', '#5FE0B5'],
]

const EYE = '#0B0C0E'
const SHINE = '#FFFFFF'

/** Small deterministic PRNG (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10

function critter(id: number): AvatarSpec {
  const [bg, body, shade] = CRITTER_PALETTES[id % CRITTER_PALETTES.length]
  const rnd = seeded(id * 7919 + 101)
  const CELL = 5
  const OFF = 12 // 8 cells * 5 = 40, centred in 64
  // half grid: 8 rows x 4 columns (0 = outer edge, 3 = centre), mirrored
  const half: boolean[][] = []
  const p = [0.3, 0.6, 0.85, 0.97]
  for (let r = 0; r < 8; r++) {
    half.push([])
    for (let c = 0; c < 4; c++) {
      let prob = p[c]
      if (r === 0) prob *= 0.45
      if (r === 7) prob = c === 1 || c === 2 ? 0.7 : 0.1
      half[r].push(rnd() < prob)
    }
  }
  // solid core so every critter reads as a face
  for (let r = 2; r <= 5; r++) for (let c = 1; c <= 3; c++) half[r][c] = true
  const shapes: AvatarShape[] = []
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const hc = c < 4 ? c : 7 - c
      if (!half[r][hc]) continue
      const edge = hc === 0 || !half[r][hc - 1] || r === 7 || (r > 0 && !half[r - 1][hc])
      shapes.push({ t: 'rect', x: OFF + c * CELL, y: OFF + r * CELL, w: CELL, h: CELL, fill: edge ? shade : body })
    }
  }
  // eyes (row 3, columns 2 and 5), sometimes wide (two cells tall)
  const tall = rnd() < 0.4
  for (const c of [2, 5]) {
    shapes.push({ t: 'rect', x: OFF + c * CELL, y: OFF + 3 * CELL, w: CELL, h: tall ? CELL * 2 : CELL, fill: EYE })
    shapes.push({ t: 'rect', x: OFF + c * CELL + 1, y: OFF + 3 * CELL + 1, w: 2, h: 2, fill: SHINE })
  }
  // mouth
  const mouth = Math.floor(rnd() * 3)
  if (mouth === 1) shapes.push({ t: 'rect', x: OFF + 3 * CELL, y: OFF + 5 * CELL + 2, w: CELL * 2, h: 2, fill: EYE })
  if (mouth === 2)
    shapes.push({ t: 'rect', x: OFF + 3 * CELL + 2, y: OFF + 5 * CELL + 1, w: CELL * 2 - 4, h: 3, fill: EYE, rx: 1 })
  return { id, kind: 'critter', bg, clip: null, shapes }
}

function planet(id: number): AvatarSpec {
  const i = id - 15
  const [bg, body, band, ring, moon] = PLANET_PALETTES[i % PLANET_PALETTES.length]
  const rnd = seeded(id * 104729 + 7)
  const cx = 32
  const cy = 33
  const pr = 14 + Math.round(rnd() * 4)
  const shapes: AvatarShape[] = []
  // stars
  for (let s = 0; s < 5; s++) {
    shapes.push({
      t: 'circle',
      cx: r1(6 + rnd() * 52),
      cy: r1(6 + rnd() * 52),
      r: r1(0.6 + rnd() * 0.6),
      fill: '#FFFFFF',
      opacity: 0.55,
    })
  }
  const hasRing = i % 5 !== 2
  const tilt = Math.round(-28 + rnd() * 56)
  const rx = pr + 10
  const ry = 4 + Math.round(rnd() * 3)
  const back = `M ${cx - rx} ${cy} A ${rx} ${ry} 0 0 1 ${cx + rx} ${cy}`
  const front = `M ${cx - rx} ${cy} A ${rx} ${ry} 0 0 0 ${cx + rx} ${cy}`
  if (hasRing) shapes.push({ t: 'ring', d: back, stroke: ring, width: 2.4, rotate: tilt })
  shapes.push({ t: 'circle', cx, cy, r: pr, fill: body })
  // bands: stripes clipped to the planet disc
  const bands = 1 + Math.floor(rnd() * 3)
  for (let b = 0; b < bands; b++) {
    const off = r1(-pr + ((b + 1) * (2 * pr)) / (bands + 1) + (rnd() - 0.5) * 3)
    const h = r1(2.5 + rnd() * 2.5)
    shapes.push({ t: 'rect', x: cx - pr, y: r1(cy + off - h / 2), w: pr * 2, h, fill: band, clip: true })
  }
  // soft shadow on the lower right half
  shapes.push({
    t: 'circle',
    cx: cx + pr * 0.55,
    cy: cy + pr * 0.55,
    r: pr,
    fill: '#000000',
    clip: true,
    opacity: 0.18,
  })
  // highlight
  shapes.push({
    t: 'circle',
    cx: cx - pr * 0.45,
    cy: cy - pr * 0.45,
    r: r1(pr * 0.22),
    fill: '#FFFFFF',
    clip: true,
    opacity: 0.35,
  })
  if (hasRing) shapes.push({ t: 'ring', d: front, stroke: ring, width: 2.4, rotate: tilt })
  // moon
  const ang = rnd() * Math.PI * 2
  const md = pr + 11
  shapes.push({
    t: 'circle',
    cx: r1(Math.min(58, Math.max(6, cx + Math.cos(ang) * md))),
    cy: r1(Math.min(58, Math.max(6, cy + Math.sin(ang) * md))),
    r: r1(2.5 + rnd() * 1.5),
    fill: moon,
  })
  return { id, kind: 'planet', bg, clip: { cx, cy, r: pr }, shapes }
}

export function avatarSpec(id: number): AvatarSpec {
  const n = ((Math.floor(id) % AVATAR_COUNT) + AVATAR_COUNT) % AVATAR_COUNT
  return n < 15 ? critter(n) : planet(n)
}

export const ALL_AVATARS: readonly number[] = Array.from({ length: AVATAR_COUNT }, (_, i) => i)

/** Deterministic default avatar for a wallet (FNV-1a hash of the address). */
export function avatarForAddress(address: string | null | undefined): number {
  if (!address) return 0
  let h = 0x811c9dc5
  for (let i = 0; i < address.length; i++) {
    h ^= address.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h % AVATAR_COUNT
}

/** The avatar to show: the user's pick, else the one derived from their wallet. */
export function resolveAvatar(chosen: number | null | undefined, address: string | null | undefined): number {
  return typeof chosen === 'number' && chosen >= 0 && chosen < AVATAR_COUNT ? chosen : avatarForAddress(address)
}

/** A random avatar id, different from `not` when given. */
export function randomAvatar(not?: number, random: () => number = Math.random): number {
  for (let i = 0; i < 8; i++) {
    const id = Math.floor(random() * AVATAR_COUNT) % AVATAR_COUNT
    if (id !== not) return id
  }
  return ((not ?? 0) + 1) % AVATAR_COUNT
}
