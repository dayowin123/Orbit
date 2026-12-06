import { CirclePayment } from '@/lib/chain/payments'
import { checkQuotedPrice, potSummary } from '@/lib/circle/ledger'
import { keys } from './fixtures'

const pay = (over: Partial<CirclePayment>): CirclePayment => ({
  round: 1,
  payer: keys[1],
  recipient: keys[0],
  token: 'USDC',
  mint: 'x',
  amountRaw: 20_000_000n,
  decimals: 6,
  usdValue: 20,
  priceUsd: 1,
  quotedAt: 0,
  signature: `s${Math.random()}`,
  blockTime: 1,
  ...over,
})

describe('pot ledger in USD', () => {
  const payments = [
    pay({}),
    pay({ payer: keys[2], token: 'SOL', mint: null, decimals: 9, amountRaw: 100_000_000n, priceUsd: 200 }), // 0.1 SOL
    pay({ payer: keys[3], token: 'SOL', mint: null, decimals: 9, amountRaw: 100_500_000n, priceUsd: 199 }),
  ]

  it('credits each contribution at its payment-time dollar value and prices it live', () => {
    const s = potSummary(payments, 60, { 'usd-coin': { usd: 1 }, solana: { usd: 210 } })
    expect(s.contributedUsd).toBe(60)
    expect(s.targetUsd).toBe(60)
    // 20 + 0.1*210 + 0.1005*210 = 62.105
    expect(s.currentUsd).toBe(62.11)
    expect(s.byToken.map((t) => [t.token, t.amountRaw, t.usdAtPayment, t.usdNow])).toEqual([
      ['SOL', 200_500_000n, 40, 42.11],
      ['USDC', 20_000_000n, 20, 20],
    ])
    expect(s.byMember.map((m) => [m.member, m.usdAtPayment, m.usdNow])).toEqual([
      [keys[1], 20, 20],
      [keys[2], 20, 21],
      [keys[3], 20, 21.11],
    ])
  })

  it('leaves the live value unknown when a token has no price', () => {
    const s = potSummary(payments, 60, { 'usd-coin': { usd: 1 } })
    expect(s.contributedUsd).toBe(60)
    expect(s.currentUsd).toBeNull()
    expect(s.byToken.find((t) => t.token === 'USDC')?.usdNow).toBe(20)
    expect(s.byToken.find((t) => t.token === 'SOL')?.usdNow).toBeNull()
    expect(potSummary(payments, 60, null).currentUsd).toBeNull()
  })

  it('is empty before anyone pays', () => {
    expect(potSummary([], 30, {})).toEqual({
      contributedUsd: 0,
      currentUsd: 0,
      targetUsd: 30,
      byToken: [],
      byMember: [],
    })
  })
})

describe('quoted price cross-check against CoinGecko history', () => {
  const h = 3_600_000
  const series: [number, number][] = [
    [0, 200],
    [h, 210],
    [2 * h, 190],
  ]
  it('matches the nearest point within tolerance', () => {
    expect(checkQuotedPrice(208, h + 60_000, series)).toMatchObject({ status: 'ok', refPrice: 210 })
    expect(checkQuotedPrice(201, 10 * 60_000, series)).toMatchObject({ status: 'ok', refPrice: 200 })
  })
  it('flags prices far from CoinGecko', () => {
    const r = checkQuotedPrice(150, 2 * h, series)
    expect(r.status).toBe('mismatch')
    if (r.status === 'mismatch') expect(r.deviation).toBeCloseTo(40 / 190, 6)
  })
  it('is unknown without nearby data', () => {
    expect(checkQuotedPrice(200, 10 * h, series)).toEqual({ status: 'unknown' })
    expect(checkQuotedPrice(200, 0, [])).toEqual({ status: 'unknown' })
    expect(checkQuotedPrice(200, 0, null)).toEqual({ status: 'unknown' })
    expect(checkQuotedPrice(0, 0, series)).toEqual({ status: 'unknown' })
  })
})
