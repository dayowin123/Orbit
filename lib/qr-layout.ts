/**
 * Turns a QR module matrix into drawable rings for the Receive sheet: the three finder squares are
 * drawn separately, modules under the centre logo are dropped, and the rest are grouped by their
 * distance from the centre so they can appear from the middle outward.
 */
export interface QrRings {
  size: number
  /** rings[d] = [row, col] of dark modules whose (square) distance from the centre is d. */
  rings: [number, number][][]
}

export function isFinder(r: number, c: number, size: number): boolean {
  const inBox = (r0: number, c0: number) => r >= r0 && r < r0 + 7 && c >= c0 && c < c0 + 7
  return inBox(0, 0) || inBox(0, size - 7) || inBox(size - 7, 0)
}

/** Groups dark modules by Chebyshev distance from the centre, skipping finders and a centre hole of `hole` modules. */
export function qrRings(matrix: (number | boolean)[][], hole = 0): QrRings {
  const size = matrix.length
  const mid = (size - 1) / 2
  const half = hole / 2
  const rings: [number, number][][] = []
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!matrix[r][c] || isFinder(r, c, size)) continue
      if (hole > 0 && Math.abs(r - mid) < half && Math.abs(c - mid) < half) continue
      const d = Math.round(Math.max(Math.abs(r - mid), Math.abs(c - mid)))
      ;(rings[d] ??= []).push([r, c])
    }
  }
  for (let i = 0; i < rings.length; i++) rings[i] ??= []
  return { size, rings }
}

/** One SVG path of rounded squares for a list of modules (cell = module size in px). */
export function modulesPath(cells: [number, number][], cell: number, fill = 0.84): string {
  const w = cell * fill
  const o = (cell - w) / 2
  const rr = w * 0.32
  const f = (n: number) => Number(n.toFixed(2))
  return cells
    .map(([r, c]) => {
      const x = c * cell + o
      const y = r * cell + o
      return `M${f(x + rr)} ${f(y)}h${f(w - 2 * rr)}a${f(rr)} ${f(rr)} 0 0 1 ${f(rr)} ${f(rr)}v${f(w - 2 * rr)}a${f(rr)} ${f(rr)} 0 0 1 ${f(-rr)} ${f(rr)}h${f(-(w - 2 * rr))}a${f(rr)} ${f(rr)} 0 0 1 ${f(-rr)} ${f(-rr)}v${f(-(w - 2 * rr))}a${f(rr)} ${f(rr)} 0 0 1 ${f(rr)} ${f(-rr)}z`
    })
    .join('')
}
