import { buildMemo, ContributionMemo, MEMO_PREFIX, parseMemo, parseMemoFor } from '@/lib/memo'
import { keys } from './fixtures'

const base: ContributionMemo = {
  circleId: 'abc123xyz0',
  round: 3,
  member: keys[1],
  usd: 20,
  token: 'SOL',
  priceUsd: 187.4213,
  ts: 1765030000,
}

describe('contribution memo v2', () => {
  it('encodes every field in a readable line', () => {
    const m = buildMemo(base)
    expect(m).toBe(`${MEMO_PREFIX} c=abc123xyz0 r=3 m=${keys[1]} usd=20.00 tok=SOL px=187.4213 ts=1765030000`)
    expect(m.length).toBeLessThan(200)
  })

  it('round-trips through parse, including RPC "[len]" prefixes and joined memos', () => {
    const m = buildMemo(base)
    expect(parseMemo(m)).toEqual(base)
    expect(parseMemo(`[${m.length}] ${m}`)).toEqual(base)
    expect(parseMemo(`[5] hello; [${m.length}] ${m}`)).toEqual(base)
  })

  it('keeps tiny and huge prices exact (no exponent notation)', () => {
    const btc = { ...base, token: 'cbBTC' as const, priceUsd: 98765.4321 }
    expect(parseMemo(buildMemo(btc))?.priceUsd).toBe(98765.4321)
    // full-precision CoinGecko floats are written with 12 significant digits
    expect(buildMemo({ ...base, priceUsd: 61.12867965932511 })).toContain('px=61.1286796593 ')
    const stable = { ...base, token: 'USDC' as const, priceUsd: 0.999812 }
    expect(buildMemo(stable)).toContain('px=0.999812')
    expect(buildMemo({ ...base, priceUsd: 0.0000012 })).toContain('px=0.0000012')
  })

  it('rejects bad input when building', () => {
    expect(() => buildMemo({ ...base, circleId: 'BAD ID' })).toThrow()
    expect(() => buildMemo({ ...base, round: 0 })).toThrow()
    expect(() => buildMemo({ ...base, member: 'nope' })).toThrow()
    expect(() => buildMemo({ ...base, usd: 0 })).toThrow()
    expect(() => buildMemo({ ...base, token: 'LTC' as any })).toThrow('Unsupported token')
    expect(() => buildMemo({ ...base, priceUsd: -1 })).toThrow()
    expect(() => buildMemo({ ...base, ts: 1.5 })).toThrow()
  })

  it('ignores unrelated or tampered memos', () => {
    const m = buildMemo(base)
    expect(parseMemo(null)).toBeNull()
    expect(parseMemo('[5] hello')).toBeNull()
    expect(parseMemo('orbit:abc123xyz0:1')).toBeNull() // v1 format is not a v2 contribution
    expect(parseMemo(m.replace('tok=SOL', 'tok=LTC'))).toBeNull()
    expect(parseMemo(m.replace('usd=20.00', 'usd=20.001'))).toBeNull()
    expect(parseMemo(m.replace(`m=${keys[1]}`, 'm=notakey'))).toBeNull()
    expect(parseMemo(m.replace('px=187.4213', 'px=1e3'))).toBeNull()
    expect(parseMemo(m.replace(' ts=1765030000', ''))).toBeNull()
    expect(parseMemoFor(m, 'zzzzzzzzzz')).toBeNull()
    expect(parseMemoFor(m, 'abc123xyz0')?.round).toBe(3)
  })
})
