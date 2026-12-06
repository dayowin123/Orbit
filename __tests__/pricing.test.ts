import {
  formatTokenAmount,
  formatUsd,
  lastUpdatedMs,
  portfolioUsd,
  spokenUsd,
  usd24hChange,
  usdPrice,
} from '@/lib/pricing'

const prices = {
  solana: { usd: 200, usd_24h_change: -1.5, last_updated_at: 1765030000 },
  'usd-coin': { usd: 0.9998 },
  broken: { usd: Number.NaN },
}

describe('USD pricing', () => {
  it('reads USD prices, change and update time', () => {
    expect(usdPrice(prices, 'solana')).toBe(200)
    expect(usdPrice(prices, 'nope')).toBeNull()
    expect(usdPrice(prices, 'broken')).toBeNull()
    expect(usd24hChange(prices, 'solana')).toBe(-1.5)
    expect(usd24hChange(prices, 'usd-coin')).toBeNull()
    expect(lastUpdatedMs(prices, 'solana')).toBe(1765030000_000)
    expect(lastUpdatedMs(prices, 'usd-coin')).toBeNull()
  })
  it('totals a portfolio in USD, skipping unpriced holdings', () => {
    const h = [
      { coinId: 'solana', amount: 2 },
      { coinId: 'usd-coin', amount: 50 },
      { coinId: null, amount: 99 },
      { coinId: 'unknown', amount: 5 },
    ]
    expect(portfolioUsd(prices, h)).toBeCloseTo(449.99, 6)
  })
  it('formats dollars and token amounts', () => {
    expect(formatUsd(1234.5)).toBe('$1,235')
    expect(formatUsd(12.5)).toBe('$12.50')
    expect(formatUsd(0)).toBe('$0.00')
    expect(formatUsd(0.01234)).toBe('$0.0123')
    expect(formatUsd(-3)).toBe('-$3.00')
    expect(spokenUsd(1500.4)).toBe('1,500 dollars')
    expect(spokenUsd(12.345)).toBe('12.35 dollars')
    expect(formatTokenAmount(0.106925131, 'SOL')).toBe('0.10692513 SOL')
    expect(formatTokenAmount(20.004)).toBe('20.004')
  })
})
