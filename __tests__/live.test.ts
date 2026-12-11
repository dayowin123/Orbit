import {
  countdown,
  easeOut,
  hasLiveFeed,
  liveLine,
  areaPath,
  isBullish,
  liveRange,
  parseCoinbaseTicker,
  parseKrakenTicker,
  priceAtFromCandles,
  priceChars,
  pushTick,
  smoothPath,
  tailLine,
  upDownSplit,
  coinbaseCandlesUrl,
} from '@/lib/live'

describe('live prices', () => {
  it('parses exchange tickers', () => {
    expect(parseCoinbaseTicker({ price: '47314.87', bid: '1' })).toBe(47314.87)
    expect(parseCoinbaseTicker({ price: 'x' })).toBeNull()
    expect(parseCoinbaseTicker(null)).toBeNull()
    expect(parseKrakenTicker({ error: [], result: { XXBTZUSD: { c: ['47341.30000', '0.006'] } } })).toBe(47341.3)
    expect(parseKrakenTicker({ error: ['EQuery:Unknown asset pair'] })).toBeNull()
  })
  it('reads the start price from 1-minute candles', () => {
    const rows = [
      [1796938860, 1, 2, 47426.97, 47381.54, 1],
      [1796938800, 1, 2, 47378.71, 47426.98, 1],
    ]
    expect(priceAtFromCandles(rows, 1796938830)).toBe(47378.71)
    expect(priceAtFromCandles(rows, 1796939000)).toBe(47426.97)
    expect(priceAtFromCandles({ message: 'err' }, 1)).toBeNull()
    expect(coinbaseCandlesUrl('BTC-USD', 0, 60)).toContain('start=1970-01-01T00:00:00.000Z')
  })
  it('only BTC, SOL, ETH and SKR have live feeds', () => {
    expect(['bitcoin', 'solana', 'ethereum', 'seeker'].every(hasLiveFeed)).toBe(true)
    expect(hasLiveFeed('bonk')).toBe(false)
    expect(hasLiveFeed(null)).toBe(false)
  })
  it('keeps a bounded, ordered rolling buffer', () => {
    let b = pushTick([], { t: 1, v: 10 }, 3)
    b = pushTick(b, { t: 1, v: 11 }, 3) // not newer: ignored
    b = pushTick(b, { t: 2, v: 0 }, 3) // bad price: ignored
    for (let t = 2; t <= 6; t++) b = pushTick(b, { t, v: t }, 3)
    expect(b.map((x) => x.t)).toEqual([4, 5, 6])
  })
  it('pads the range and includes the target', () => {
    const r = liveRange([100, 110], 90)
    expect(r.min).toBeLessThan(90)
    expect(r.max).toBeGreaterThan(110)
    const flat = liveRange([5, 5])
    expect(flat.max).toBeGreaterThan(flat.min)
  })
  it('draws smooth paths', () => {
    expect(smoothPath([0], [0])).toBe('')
    expect(smoothPath([0, 10], [0, 5])).toBe('M0.0 0.0 L10.0 5.0')
    expect(smoothPath([0, 10, 20], [0, 5, 0])).toMatch(/^M0\.0 0\.0 Q10\.0 5\.0 15\.0 2\.5 L20\.0 0\.0$/)
    expect(easeOut(0)).toBe(0)
    expect(easeOut(1)).toBe(1)
    expect(easeOut(2)).toBe(1)
  })
  it('scrolls the live line with time and puts the head at the right edge', () => {
    const g = liveLine([0, 1000, 2000], [10, 12, 11], 2500, 2000, 11.5, 9, 13, 200, 100, 4)
    expect(g.x).toBe(196)
    expect(g.d.startsWith('M4.0')).toBe(true) // clipped at the left edge
    const old = liveLine([0], [10], 100_000, 2000, 10, 9, 11, 200, 100, 4)
    expect(old.d).toMatch(/^M4\.0 50\.0 L196\.0 50\.0$/)
    const t = tailLine([1, 2, 3], 4, 0, 5, 100, 50, 2)
    expect(t.x).toBe(98)
    expect(t.d.split(/[MQL]/).length).toBeGreaterThan(3)
    expect(t.x0).toBe(2)
    expect(g.x0).toBe(4)
    expect(areaPath(old.d, old.x0, old.x, 100)).toBe('M4.0 50.0 L196.0 50.0 L196.0 100.0 L4.0 100.0 Z')
    expect(areaPath('', 0, 1, 2)).toBe('')
  })
  it('colours by direction: green at or above the target, red below, never red when bullish', () => {
    expect(isBullish(101, 100)).toBe(true)
    expect(isBullish(100, 100)).toBe(true)
    expect(isBullish(99, 100)).toBe(false)
    // a target wins over a negative 24h change
    expect(isBullish(101, 100, -5)).toBe(true)
    // no target: follow the 24h change, then the line's own trend
    expect(isBullish(50, null, 1.2)).toBe(true)
    expect(isBullish(50, null, -0.3)).toBe(false)
    expect(isBullish(50, null, null, 40)).toBe(true)
    expect(isBullish(30, null, null, 40)).toBe(false)
    expect(isBullish(null, 100)).toBe(true)
  })
  it('formats the countdown', () => {
    expect(countdown(1000, 1000 * 1000 - 65_000)).toBe('01:05')
    expect(countdown(10_000, 0)).toBe('2:46:40')
    expect(countdown(10, 20_000)).toBe('00:00')
  })
  it('splits stakes into Up and Down against the start price', () => {
    const e = [
      { guess: 110, stakeUsdc: 3 },
      { guess: 90, stakeUsdc: 1 },
      { guess: 100, stakeUsdc: 5 },
    ]
    expect(upDownSplit(e, 100)).toEqual({ up: 75, down: 25 })
    expect(upDownSplit(e, null)).toBeNull()
    expect(upDownSplit([{ guess: 100, stakeUsdc: 2 }], 100)).toBeNull()
  })
  it('splits a price into rolling digits', () => {
    expect(priceChars('$1,2').map((c) => c.digit)).toEqual([null, 1, null, 2])
  })
})
