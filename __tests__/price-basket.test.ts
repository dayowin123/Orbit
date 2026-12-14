import {
  MAX_IDS,
  pickRows,
  PRICE_BASKET,
  priceTooOld,
  QUOTE_ERROR_RETRY_MS,
  QUOTE_MAX_PRICE_AGE_S,
  shouldAutoRefreshQuote,
  widenIds,
} from '@/lib/price-basket'
import { coingeckoIdsFor, WATCH_ASSETS } from '@/lib/tokens'
import { KNOWN_MINT_IDS, SKR_COINGECKO_ID } from '@/lib/config'
import { WIDGET_COINS } from '@/lib/widget-layout'
import { QUOTE_TTL_MS } from '@/lib/quote'

// The markets strip lives in services/hooks (React); its list is repeated here on purpose.
const STRIP = ['seeker', 'bitcoin', 'solana', 'ethereum', 'bonk', 'jupiter-exchange-solana']
const NUDGES = ['solana', 'seeker', 'bitcoin', 'ethereum']

describe('shared CoinGecko price basket', () => {
  it('covers every coin Teza8 prices by default, so those calls share one proxy cache entry', () => {
    const all = [
      ...STRIP,
      ...NUDGES,
      ...coingeckoIdsFor(),
      SKR_COINGECKO_ID,
      ...WIDGET_COINS.map((c) => c.id),
      ...WATCH_ASSETS.map((a) => a.coingeckoId),
      ...Object.values(KNOWN_MINT_IDS).map((k) => k.id),
    ]
    for (const id of all) expect(PRICE_BASKET).toContain(id)
  })

  it('home, strip, quote and nudges ask for byte-for-byte the same ids', () => {
    const home = widenIds([...coingeckoIdsFor(), SKR_COINGECKO_ID]).join(',')
    expect(widenIds(STRIP).join(',')).toBe(home)
    expect(widenIds(['solana']).join(',')).toBe(home)
    expect(widenIds(NUDGES).join(',')).toBe(home)
    expect(widenIds(['usd-coin', 'usd-coin']).join(',')).toBe(home)
  })

  it('adds coins outside the basket, sorted and de-duplicated', () => {
    const ids = widenIds(['pepe', 'Solana', 'pepe'])
    expect(ids).toContain('pepe')
    expect(ids).toEqual([...ids].sort())
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('falls back to just the asked ids when the union would pass the 50-id limit', () => {
    const many = Array.from({ length: 45 }, (_, i) => `coin-${i}`)
    expect(widenIds(many)).toEqual([...many].sort())
    expect(widenIds(many).length).toBeLessThanOrEqual(MAX_IDS)
  })

  it('pickRows returns only the asked coins, in the order CoinGecko sent them', () => {
    const rows = [{ id: 'bitcoin' }, { id: 'ethereum' }, { id: 'seeker' }, { id: 'tether' }]
    expect(pickRows(rows, ['seeker', 'bitcoin']).map((r) => r.id)).toEqual(['bitcoin', 'seeker'])
    expect(pickRows(rows, ['none'])).toEqual([])
  })
})

describe('quotes are never priced from an old proxy copy', () => {
  it('refuses STALE copies and copies older than the allowed age', () => {
    expect(priceTooOld('STALE', '5', QUOTE_MAX_PRICE_AGE_S)).toBe(true)
    expect(priceTooOld('HIT', String(QUOTE_MAX_PRICE_AGE_S + 1), QUOTE_MAX_PRICE_AGE_S)).toBe(true)
    expect(priceTooOld('HIT', '59', QUOTE_MAX_PRICE_AGE_S)).toBe(false)
    expect(priceTooOld('MISS', '0', QUOTE_MAX_PRICE_AGE_S)).toBe(false)
    // an older proxy sends neither header: allowed (same as before)
    expect(priceTooOld(null, null, QUOTE_MAX_PRICE_AGE_S)).toBe(false)
  })

  it('the allowed age stays within a quote window and a half', () => {
    expect(QUOTE_MAX_PRICE_AGE_S * 1000).toBeLessThanOrEqual(QUOTE_TTL_MS * 1.5)
  })

  it('an expired quote refreshes at once, but waits after a failed refresh', () => {
    const base = { expired: true, fetching: false, hasError: false, errorAt: 0, now: 100_000 }
    expect(shouldAutoRefreshQuote(base)).toBe(true)
    expect(shouldAutoRefreshQuote({ ...base, fetching: true })).toBe(false)
    expect(shouldAutoRefreshQuote({ ...base, expired: false })).toBe(false)
    expect(shouldAutoRefreshQuote({ ...base, hasError: true, errorAt: 99_000 })).toBe(false)
    expect(shouldAutoRefreshQuote({ ...base, hasError: true, errorAt: 100_000 - QUOTE_ERROR_RETRY_MS })).toBe(true)
  })
})
