import {
  amountForUsd,
  canonicalPrice,
  priceToString,
  formatUnits,
  isPriceStale,
  isQuoteExpired,
  makeQuote,
  priceLabel,
  QUOTE_TTL_MS,
  quoteSecondsLeft,
  scaleDecimal,
  toDecimalString,
  usdValueOf,
  VOLATILE_BUFFER_BPS,
} from '@/lib/quote'

describe('dollar share → token amount', () => {
  it('converts exactly for stablecoins at $1', () => {
    expect(amountForUsd(20, 1, 6)).toBe(20_000_000n)
    expect(amountForUsd(12.5, 1, 6)).toBe(12_500_000n)
  })

  it('rounds UP to the token decimals so the share is always covered', () => {
    // 20 / 0.9998 = 20.004000800… USDC → 20.004001
    expect(amountForUsd(20, 0.9998, 6)).toBe(20_004_001n)
    // 20 / 187.42 SOL = 0.106712197…  → 106712198 lamports
    expect(amountForUsd(20, 187.42, 9)).toBe(106_712_198n)
    // 20 / 98765.43 BTC = 0.00020250000…02 (20250 sats is worth $19.9999996), so 20251 sats
    const sats = amountForUsd(20, 98765.43, 8)
    expect(sats).toBe(20_251n)
    expect((Number(sats) / 1e8) * 98765.43).toBeGreaterThanOrEqual(20)
    expect(((Number(sats) - 1) / 1e8) * 98765.43).toBeLessThan(20)
  })

  it('never undershoots across many prices and decimals', () => {
    for (const price of [0.0000123, 0.5, 0.99991, 1, 1.0001, 3.3333, 187.4213, 3456.78, 101234.56]) {
      for (const decimals of [0, 2, 6, 8, 9]) {
        const raw = amountForUsd(37.21, price, decimals)
        const value = (Number(raw) / 10 ** decimals) * price
        expect(value).toBeGreaterThanOrEqual(37.21 - 1e-9)
        // one unit less would not cover it
        if (raw > 0n) expect(((Number(raw) - 1) / 10 ** decimals) * price).toBeLessThan(37.21 + 1e-9)
      }
    }
  })

  it('adds the volatility buffer', () => {
    expect(amountForUsd(100, 1, 6, 50)).toBe(100_500_000n)
    expect(amountForUsd(20, 200, 9, VOLATILE_BUFFER_BPS)).toBe(100_500_000n)
  })

  it('rejects invalid inputs', () => {
    expect(() => amountForUsd(0, 1, 6)).toThrow('Share')
    expect(() => amountForUsd(10, 0, 6)).toThrow('price')
    expect(() => amountForUsd(10, Number.NaN, 6)).toThrow('price')
    expect(() => amountForUsd(10, 1, 6.5)).toThrow('decimals')
    expect(() => amountForUsd(10, 1, 6, -1)).toThrow('buffer')
  })

  it('handles decimal strings and unit formatting', () => {
    expect(toDecimalString(187.42)).toBe('187.42')
    expect(toDecimalString(0.0000012)).toBe('0.0000012')
    expect(toDecimalString(100)).toBe('100')
    expect(scaleDecimal('1.5', 6)).toBe(1_500_000n)
    expect(scaleDecimal('0.1234567', 6)).toBe(123_456n)
    expect(() => scaleDecimal('1e3', 6)).toThrow()
    expect(formatUnits(106_712_198n, 9)).toBe('0.106712198')
    expect(formatUnits(20_000_000n, 6)).toBe('20')
    expect(formatUnits(5n, 0)).toBe('5')
    expect(usdValueOf(20_000_000n, 6, 0.9998)).toBeCloseTo(19.996, 9)
  })
})

describe('canonical prices (quote ↔ memo ↔ verifier agree)', () => {
  it('keeps 12 significant digits without exponent notation', () => {
    expect(priceToString(61.12867965932511)).toBe('61.1286796593')
    expect(priceToString(46589.69212652146)).toBe('46589.6921265')
    expect(priceToString(0.9995898065051393)).toBe('0.999589806505')
    expect(priceToString(0.00821000435711001)).toBe('0.00821000435711')
    expect(priceToString(0.0000012)).toBe('0.0000012')
    expect(priceToString(100)).toBe('100')
    expect(() => priceToString(0)).toThrow()
  })

  it('round-trips through the memo string for real full-precision CoinGecko prices', () => {
    for (const raw of [
      61.12867965932511, 46589.69212652146, 0.9995898065051393, 0.00821000435711001, 1429.2104278539107,
    ]) {
      const p = canonicalPrice(raw)
      expect(priceToString(Number(priceToString(p)))).toBe(priceToString(p))
      for (const decimals of [6, 8, 9]) {
        const q = makeQuote({ token: 'X', coingeckoId: 'x', usd: 20, priceUsd: raw, decimals, stable: false, now: 0 })
        const parsedPx = Number(priceToString(q.priceUsd)) // what the verifier reads from the memo
        expect(q.amountRaw >= amountForUsd(20, parsedPx, decimals, 0)).toBe(true)
        const exact = makeQuote({
          token: 'X',
          coingeckoId: 'x',
          usd: 20,
          priceUsd: raw,
          decimals,
          stable: true,
          now: 0,
        })
        expect(exact.amountRaw).toBe(amountForUsd(20, parsedPx, decimals, 0))
      }
    }
  })
})

describe('quotes', () => {
  const t0 = 1_765_030_000_000

  it('builds a stablecoin quote with no buffer', () => {
    const q = makeQuote({
      token: 'USDC',
      coingeckoId: 'usd-coin',
      usd: 20,
      priceUsd: 1,
      decimals: 6,
      stable: true,
      now: t0,
    })
    expect(q.bufferBps).toBe(0)
    expect(q.amountRaw).toBe(20_000_000n)
    expect(q.amount).toBe('20')
    expect(q.valueUsd).toBe(20)
    expect(q.expiresAt).toBe(t0 + QUOTE_TTL_MS)
  })

  it('builds a volatile quote with buffer, value above the share', () => {
    const q = makeQuote({
      token: 'SOL',
      coingeckoId: 'solana',
      usd: 20,
      priceUsd: 187.42,
      decimals: 9,
      stable: false,
      now: t0,
    })
    expect(q.bufferBps).toBe(VOLATILE_BUFFER_BPS)
    expect(q.amount).toBe('0.107245759')
    expect(q.valueUsd).toBeGreaterThan(20)
    expect(q.valueUsd).toBeLessThan(20.11)
  })

  it('expires after 60 seconds and counts down', () => {
    const q = makeQuote({
      token: 'SOL',
      coingeckoId: 'solana',
      usd: 5,
      priceUsd: 150,
      decimals: 9,
      stable: false,
      now: t0,
    })
    expect(QUOTE_TTL_MS).toBe(60_000)
    expect(isQuoteExpired(q, t0)).toBe(false)
    expect(quoteSecondsLeft(q, t0)).toBe(60)
    expect(quoteSecondsLeft(q, t0 + 59_001)).toBe(1)
    expect(isQuoteExpired(q, t0 + 59_999)).toBe(false)
    expect(isQuoteExpired(q, t0 + 60_000)).toBe(true)
    expect(quoteSecondsLeft(q, t0 + 120_000)).toBe(0)
  })

  it('flags stale CoinGecko prices', () => {
    const fresh = makeQuote({
      token: 'SOL',
      coingeckoId: 'solana',
      usd: 5,
      priceUsd: 150,
      decimals: 9,
      stable: false,
      now: t0,
      priceUpdatedAt: t0 - 60_000,
    })
    const stale = { ...fresh, priceUpdatedAt: t0 - 6 * 60_000 }
    const unknown = { ...fresh, priceUpdatedAt: null }
    expect(isPriceStale(fresh)).toBe(false)
    expect(isPriceStale(stale)).toBe(true)
    expect(isPriceStale(unknown)).toBe(false)
  })

  it('labels prices', () => {
    expect(priceLabel('SOL', 187.4213)).toBe('1 SOL = $187.4213')
    expect(priceLabel('cbBTC', 98765.4321)).toBe('1 cbBTC = $98,765.43')
    expect(priceLabel('USDC', 0.99981234)).toBe('1 USDC = $0.999812')
  })
})
