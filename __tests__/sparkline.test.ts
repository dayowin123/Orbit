import { downsample, seriesValues, sparkline } from '@/lib/sparkline'

describe('sparkline', () => {
  it('maps values into the box, low values at the bottom', () => {
    const s = sparkline([1, 2, 3], 100, 20, 0)
    expect(s.points).toBe('0.0,20.0 50.0,10.0 100.0,0.0')
    expect(s.changePct).toBe(200)
    expect([s.min, s.max]).toEqual([1, 3])
  })
  it('draws a flat line in the middle and handles too little data', () => {
    expect(sparkline([5, 5], 10, 10, 0).points).toBe('0.0,5.0 10.0,5.0')
    expect(sparkline([5], 10, 10).points).toBe('')
    expect(sparkline([], 10, 10).changePct).toBeNull()
  })
  it('downsamples long series keeping the ends', () => {
    const v = Array.from({ length: 169 }, (_, i) => i)
    const d = downsample(v, 60)
    expect(d).toHaveLength(60)
    expect(d[0]).toBe(0)
    expect(d[59]).toBe(168)
  })
  it('reads CoinGecko market_chart prices', () => {
    expect(
      seriesValues([
        [1, 10],
        [2, 11],
      ]),
    ).toEqual([10, 11])
    expect(seriesValues(undefined)).toEqual([])
  })
})
