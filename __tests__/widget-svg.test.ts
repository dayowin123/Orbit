import { downsample, progressSvg, sparklineSvg } from '@/lib/widget-svg'

describe('widget svg', () => {
  it('downsamples but keeps first and last points', () => {
    const v = Array.from({ length: 169 }, (_, i) => i)
    const d = downsample(v, 48)
    expect(d).toHaveLength(48)
    expect(d[0]).toBe(0)
    expect(d[47]).toBe(168)
  })
  it('draws a line, a fill and the latest dot inside the box', () => {
    const svg = sparklineSvg([1, 3, 2, 5], 160, 48, '#2EBD6B')
    expect(svg).toContain('<path')
    expect(svg).toContain('stroke="#2EBD6B"')
    const nums = [...svg.matchAll(/(\d+(\.\d+)?),(\d+(\.\d+)?)/g)].map((m) => [Number(m[1]), Number(m[3])])
    for (const [x, y] of nums) {
      expect(x).toBeLessThanOrEqual(160)
      expect(y).toBeLessThanOrEqual(48)
    }
  })
  it('falls back to a flat dashed line without data', () => {
    expect(sparklineSvg([], 100, 40, '#fff')).toContain('stroke-dasharray')
  })
  it('clamps progress', () => {
    expect(progressSvg(2, 100, 6, '#4F7CFF', '#222')).toContain('width="100"')
    expect(progressSvg(-1, 100, 6, '#4F7CFF', '#222')).not.toContain('fill="#4F7CFF"')
  })
})
