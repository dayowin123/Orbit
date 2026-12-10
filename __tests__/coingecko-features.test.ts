import {
  afterFire,
  alertTargets,
  alertUrl,
  describeAlert,
  evaluateAlert,
  MOVE_COOLDOWN_MS,
  PriceAlert,
  validateAlertInput,
} from '@/lib/alerts'
import {
  ageText,
  extractMint,
  looksLikeMint,
  parseOnchainToken,
  parsePools,
  parseTokenInfo,
  summarizeRisk,
} from '@/lib/onchain'
import { changeLabel, portfolioChange24h } from '@/lib/pricing'

const SKR = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3'
const NOW = Date.parse('2026-12-06T12:00:00Z')

const alert = (over: Partial<PriceAlert>): PriceAlert => ({
  id: 'a1',
  kind: 'coin',
  ref: 'bitcoin',
  symbol: 'BTC',
  name: 'Bitcoin',
  condition: 'above',
  value: 100_000,
  createdAt: 0,
  active: true,
  ...over,
})

describe('price alerts', () => {
  it('fires above/below once, then switches off', () => {
    const a = alert({})
    expect(evaluateAlert(a, { priceUsd: 99_000, change24hPct: 1 }, NOW).fire).toBe(false)
    const r = evaluateAlert(a, { priceUsd: 101_000, change24hPct: 1 }, NOW)
    expect(r.fire).toBe(true)
    expect(r.title).toBe('BTC is above $100,000')
    expect(r.body).toMatch(/Price data by CoinGecko/)
    const done = afterFire(a, NOW)
    expect(done.active).toBe(false)
    expect(evaluateAlert(done, { priceUsd: 120_000, change24hPct: 1 }, NOW).fire).toBe(false)
    const below = alert({ condition: 'below', value: 0.01, symbol: 'SKR', name: 'Seeker' })
    expect(evaluateAlert(below, { priceUsd: 0.0082, change24hPct: null }, NOW).title).toBe('SKR is below $0.01')
  })

  it('fires on a 24h move either way, at most once a day', () => {
    const a = alert({ condition: 'move', value: 10 })
    expect(evaluateAlert(a, { priceUsd: 1, change24hPct: 9.9 }, NOW).fire).toBe(false)
    expect(evaluateAlert(a, { priceUsd: 1, change24hPct: -12.3 }, NOW).title).toBe('BTC is down 12.3% in 24h')
    const fired = afterFire(a, NOW)
    expect(fired.active).toBe(true)
    expect(evaluateAlert(fired, { priceUsd: 1, change24hPct: 15 }, NOW + 3_600_000).fire).toBe(false)
    expect(evaluateAlert(fired, { priceUsd: 1, change24hPct: 15 }, NOW + MOVE_COOLDOWN_MS + 1).fire).toBe(true)
  })

  it('ignores missing prices and validates input', () => {
    expect(evaluateAlert(alert({}), undefined, NOW).fire).toBe(false)
    expect(evaluateAlert(alert({}), { priceUsd: null, change24hPct: null }, NOW).fire).toBe(false)
    expect(validateAlertInput('above', 0)).not.toBeNull()
    expect(validateAlertInput('move', 5000)).not.toBeNull()
    expect(validateAlertInput('below', 1.5)).toBeNull()
  })

  it('batches targets into one coin call and one onchain call and deep-links', () => {
    const t = alertTargets([
      alert({ id: '1' }),
      alert({ id: '2', ref: 'bitcoin', condition: 'move', value: 5 }),
      alert({ id: '3', kind: 'token', ref: SKR }),
      alert({ id: '4', ref: 'solana', active: false }),
    ])
    expect(t).toEqual({ coinIds: ['bitcoin'], mints: [SKR] })
    expect(alertUrl({ kind: 'token', ref: SKR })).toBe(`teza8://token/${SKR}`)
    expect(describeAlert({ symbol: 'SOL', condition: 'move', value: 8 })).toBe('SOL moves 8% in 24h')
  })
})

const tokenJson = {
  data: {
    attributes: {
      address: SKR,
      name: 'Seeker',
      symbol: 'SKR',
      image_url: 'https://img/x.png',
      coingecko_coin_id: 'seeker',
      price_usd: '0.0082',
      fdv_usd: '88608045.8',
      market_cap_usd: '61452929.5',
      total_reserve_in_usd: '486167.9',
      volume_usd: { h24: '169058.2' },
    },
  },
}

const poolsJson = {
  data: [
    {
      id: 'solana_VY1ZQXjqBwvuWgVfTfhqanJe96GGoQrX7xZZDrWPGiT',
      attributes: {
        address: 'VY1ZQXjqBwvuWgVfTfhqanJe96GGoQrX7xZZDrWPGiT',
        name: 'SKR / SOL',
        base_token_price_usd: '0.0082',
        reserve_in_usd: '300000',
        volume_usd: { h24: '120000' },
        price_change_percentage: { h24: '9.5' },
        pool_created_at: '2026-01-21T10:00:00Z',
        transactions: { h24: { buys: 800, sells: 650, buyers: 300, sellers: 280 } },
      },
      relationships: {
        dex: { data: { id: 'orca' } },
        base_token: { data: { id: `solana_${SKR}` } },
      },
    },
  ],
}

describe('scan before you buy', () => {
  it('parses onchain token, pools and info (missing fields become null)', () => {
    const t = parseOnchainToken(tokenJson)!
    expect(t).toMatchObject({ symbol: 'SKR', priceUsd: 0.0082, liquidityUsd: 486167.9, volume24hUsd: 169058.2 })
    const [p] = parsePools(poolsJson)
    expect(p).toMatchObject({ name: 'SKR / SOL', dex: 'orca', buys24h: 800, sells24h: 650, baseTokenAddress: SKR })
    const i = parseTokenInfo({ data: { attributes: { address: SKR, mint_authority: 'no', freeze_authority: 'no' } } })!
    expect(i.holders).toBeNull()
    expect(i.gtScore).toBeNull()
    expect(parseOnchainToken({})).toBeNull()
    expect(parsePools({ errors: [] })).toEqual([])
  })

  it('summarises an established token with few red flags', () => {
    const r = summarizeRisk(
      parseOnchainToken(tokenJson),
      parseTokenInfo({
        data: {
          attributes: {
            address: SKR,
            mint_authority: 'no',
            freeze_authority: 'no',
            gt_score: 80,
            holders: { count: 50000, distribution_percentage: { top_10: '20.5' } },
          },
        },
      }),
      parsePools(poolsJson),
      NOW,
    )
    expect(r.level).toBe('lower')
    expect(r.notes.join(' ')).toMatch(/No one can mint more/)
    expect(r.notes.join(' ')).toMatch(/Trading for 11 months/)
  })

  it('flags a brand-new token with live authorities and thin liquidity', () => {
    const r = summarizeRisk(
      { ...parseOnchainToken(tokenJson)!, liquidityUsd: 4000 },
      parseTokenInfo({
        data: {
          attributes: {
            address: SKR,
            mint_authority: 'Hx7…',
            freeze_authority: 'no',
            gt_score: 12,
            holders: { distribution_percentage: { top_10: '85' } },
          },
        },
      }),
      [{ ...parsePools(poolsJson)[0], createdAt: '2026-12-06T02:00:00Z', buys24h: 400, sells24h: 0 }],
      NOW,
    )
    expect(r.level).toBe('high')
    const text = r.notes.join(' ')
    expect(text).toMatch(/can still mint/)
    expect(text).toMatch(/top 10 holders own 85%/)
    expect(text).toMatch(/Very little liquidity/)
    expect(text).toMatch(/Brand new/)
    expect(text).toMatch(/no sells/)
  })

  it('says unknown when CoinGecko has nothing', () => {
    expect(summarizeRisk(null, null, [], NOW).level).toBe('unknown')
  })

  it('reads mints from QR payloads and pool ages', () => {
    expect(looksLikeMint(SKR)).toBe(true)
    expect(looksLikeMint('hello')).toBe(false)
    expect(extractMint(`solana:${SKR}?amount=1`)).toBe(SKR)
    expect(extractMint(`https://www.geckoterminal.com/solana/tokens/${SKR}`)).toBe(SKR)
    expect(extractMint('orbit://join?v=1')).toBeNull()
    expect(ageText('2026-12-06T09:00:00Z', NOW)).toBe('3 hours')
    expect(ageText('2026-11-26T12:00:00Z', NOW)).toBe('10 days')
    expect(ageText(null, NOW)).toBeNull()
  })
})

describe('wallet 24h change from CoinGecko', () => {
  it('weights each holding by its own 24h change', () => {
    // SOL $110 now after +10% (was $100); USDC $50 flat; an unpriced token is ignored
    const r = portfolioChange24h([
      { valueUsd: 110, change24hPct: 10 },
      { valueUsd: 50, change24hPct: 0 },
      { valueUsd: null, change24hPct: 50 },
      { valueUsd: 20, change24hPct: null },
    ])
    expect(r.changeUsd).toBeCloseTo(10, 6)
    expect(r.changePct).toBeCloseTo((10 / 170) * 100, 6)
    expect(changeLabel(r.changeUsd, r.changePct)).toBe('+$10.00 (+5.88%) 24h')
    expect(changeLabel(-2, -1)).toBe('−$2.00 (−1.00%) 24h')
    expect(portfolioChange24h([]).changePct).toBeNull()
  })
})
