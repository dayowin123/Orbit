import { migrateCircles } from '@/lib/settings'
import { decodeInvite, encodeInvite, generateCircleId, parseInviteUrl, validateCircle } from '@/lib/circle/invite'
import { isRetiredTestCircleId } from '@/lib/circle/types'
import { parseSynced } from '@/lib/circle/sync'
import { circleSummary } from '@/lib/circle/summary'
import { coingeckoIdsFor, isPayable, tokenByMint, tokensFor } from '@/lib/tokens'
import { explorerTxUrl, SOLANA_CHAIN } from '@/lib/config'
import {
  chartWidthFor,
  coinRowsFrom,
  coinsForLayout,
  nextRotation,
  rotationIndex,
  simplePriceFrom,
  SMALL_ROTATION,
  WIDGET_COINS,
  widgetLayout,
  widgetSymbol,
} from '@/lib/widget-layout'
import { base64urlEncode, utf8Encode } from '@/lib/base64url'
import { keys, makeCircle } from './fixtures'

const wire = (o: Record<string, unknown>) => base64urlEncode(utf8Encode(JSON.stringify(o)))
const TEST_ID = 'abc123xyz0test'

describe('mainnet only (the Test network is gone)', () => {
  it('has one chain, one explorer and the mainnet token list', () => {
    expect(SOLANA_CHAIN).toBe('solana:mainnet')
    expect(explorerTxUrl('sig')).toBe('https://explorer.solana.com/tx/sig')
    expect(tokensFor().map((t) => t.symbol)).toEqual(['USDC', 'USDT', 'SOL', 'cbBTC', 'whETH'])
    expect(isPayable('USDC')).toBe(true)
    // the devnet USDC mint is not a payable token
    expect(tokenByMint('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU')).toBeUndefined()
    expect(coingeckoIdsFor()).not.toContain('seeker')
  })

  it('makes 10-character Circle ids again', () => {
    let i = 0
    const id = generateCircleId(() => (i++ % 36) / 36)
    expect(id).toHaveLength(10)
    expect(isRetiredTestCircleId(id)).toBe(false)
    expect(isRetiredTestCircleId(TEST_ID)).toBe(true)
    // 'test' at the end of a normal 10-character id is just letters
    expect(isRetiredTestCircleId('abcdefteST')).toBe(false)
    expect(isRetiredTestCircleId('abcdeftest')).toBe(false)
    expect(isRetiredTestCircleId(undefined)).toBe(false)
  })

  it('opens invites that still carry a network as mainnet', () => {
    const c = makeCircle()
    for (const w of ['devnet', 'mainnet', undefined]) {
      const d = wire({ i: c.id, n: c.name, u: 10, c: 'weekly', s: c.startDate, p: c.members, w })
      expect(decodeInvite(d).network).toBe('mainnet')
      expect(parseInviteUrl(`orbit://join?v=2&d=${d}&network=devnet`).network).toBe('mainnet')
    }
    expect(validateCircle(makeCircle())).toEqual([])
    expect(decodeInvite(encodeInvite(c))).toEqual(c)
  })

  it('refuses invites for Test network Circles with a clear message', () => {
    const d = wire({ i: TEST_ID, n: 'Test fam', u: 5, c: 'weekly', s: '2026-12-07', p: keys, w: 'devnet' })
    expect(() => decodeInvite(d)).toThrow(/Test network Circle/)
  })

  it('drops stored Test Circles without crashing and keeps the rest', () => {
    const stored = [
      { ...makeCircle({ id: TEST_ID }), network: 'devnet' },
      makeCircle(),
      { ...makeCircle({ id: 'oldone1234' }), network: 'devnet' },
    ]
    const out = migrateCircles(stored)
    expect(out.map((c) => c.id)).toEqual(['abc123xyz0', 'oldone1234'])
    expect(out.every((c) => c.network === 'mainnet')).toBe(true)
  })

  it('ignores Test Circles the Circle server still holds', () => {
    const record = (id: string) => ({ circle: makeCircle({ id }), host: keys[0], version: 1, updatedAt: 1 })
    expect(parseSynced(record(TEST_ID))).toBeNull()
    expect(parseSynced(record('abc123xyz0'))?.circle.network).toBe('mainnet')
  })
})

describe('Circle summary card', () => {
  it('reports the round, progress and collector', () => {
    const c = makeCircle({ startDate: '2026-12-07' })
    const s = circleSummary(c, [], keys[1], new Date('2026-12-08T12:00:00Z'))
    expect(s.status).toBe('Round 1 of 4')
    expect(s.stage).toBe('active')
    expect(s.paid).toBe(0)
    expect(s.owed).toBe(3)
    expect(s.progress).toBe(0)
    expect(s.payoutUsd).toBe(30)
    expect(s.collector).toBe(keys[0])
    expect(s.myRound).toBe(2)
  })

  it('says when a Circle is waiting or has not started', () => {
    const alone = makeCircle({ members: [keys[0]] })
    expect(circleSummary(alone, [], keys[0], new Date('2026-12-08T00:00:00Z')).stage).toBe('waiting')
    const later = makeCircle({ startDate: '2027-01-05' })
    expect(circleSummary(later, [], null, new Date('2026-12-08T00:00:00Z')).status).toBe('Starts Jan 5')
  })
})

describe('widget layouts', () => {
  it('picks small, medium or large from the launcher size', () => {
    expect(widgetLayout(110, 40)).toBe('small') // 2x1
    expect(widgetLayout(250, 60)).toBe('small') // 4x1 is too short for a list
    expect(widgetLayout(120, 180)).toBe('small') // too narrow for a list
    expect(widgetLayout(160, 160)).toBe('medium') // 2x2
    expect(widgetLayout(250, 120)).toBe('medium') // 4x2
    expect(widgetLayout(250, 180)).toBe('medium') // five coins and the tiles need a bit more height
    expect(widgetLayout(250, 200)).toBe('large') // 4x3
    expect(widgetLayout(320, 300)).toBe('large')
    expect(widgetLayout(0, 0)).toBe('medium') // unknown size
    expect(widgetLayout(NaN, 100)).toBe('medium')
  })

  it('lists 1, 3 or 5 coins by layout', () => {
    expect(WIDGET_COINS.map((c) => c.symbol)).toEqual(['SKR', 'SOL', 'BTC', 'ETH', 'JUP'])
    expect(coinsForLayout('medium').map(widgetSymbol)).toEqual(['SKR', 'SOL', 'BTC'])
    expect(coinsForLayout('large').map(widgetSymbol)).toEqual(['SKR', 'SOL', 'BTC', 'ETH', 'JUP'])
    expect(coinsForLayout('small')).toEqual(['seeker'])
    expect(coinsForLayout('small', 2).map(widgetSymbol)).toEqual(['BTC'])
    expect(widgetSymbol('nope')).toBe('?')
  })

  it('rotates the small widget through SKR, SOL, BTC, ETH, one per update', () => {
    expect(SMALL_ROTATION.map(widgetSymbol)).toEqual(['SKR', 'SOL', 'BTC', 'ETH'])
    // no earlier snapshot (or one from an older build): start at SKR
    expect(nextRotation(undefined)).toBe(0)
    expect(nextRotation('x')).toBe(0)
    let r: number | undefined
    const seen: string[] = []
    for (let i = 0; i < 6; i++) {
      r = nextRotation(r)
      seen.push(widgetSymbol(coinsForLayout('small', r)[0]))
    }
    expect(seen).toEqual(['SKR', 'SOL', 'BTC', 'ETH', 'SKR', 'SOL'])
    expect(rotationIndex(7)).toBe(3)
    expect(rotationIndex(-1)).toBe(0)
    expect(rotationIndex(1.5)).toBe(0)
  })

  it('fits the SKR mini chart on wide medium widgets only', () => {
    expect(chartWidthFor(160, 'medium')).toBe(0) // 2x2: no room
    expect(chartWidthFor(250, 'medium')).toBe(72)
    expect(chartWidthFor(2000, 'medium')).toBe(90)
    expect(chartWidthFor(300, 'small')).toBe(0)
    expect(chartWidthFor(300, 'large')).toBe(0)
  })
})

describe('widget coin data', () => {
  const fmt = (n: number) => `$${n.toFixed(2)}`
  const rows = [
    { id: 'seeker', current_price: 0.02, price_change_percentage_24h: -1.5, sparkline_in_7d: { price: [1, 2] } },
    { id: 'solana', current_price: 150, price_change_percentage_24h: 2 },
    { id: 'bitcoin', current_price: 90000, price_change_percentage_24h: null },
    { id: 'usd-coin', current_price: 1, price_change_percentage_24h: 0.01 },
  ]

  it('builds every coin row from one markets answer, keeping old values for missing coins', () => {
    const prev = [{ id: 'ethereum', symbol: 'ETH', price: '$3000.00', change: 1 }]
    const out = coinRowsFrom(rows, prev, fmt)
    expect(out.map((r) => r.symbol)).toEqual(['SKR', 'SOL', 'BTC', 'ETH', 'JUP'])
    expect(out[0]).toEqual({ id: 'seeker', symbol: 'SKR', price: '$0.02', change: -1.5 })
    expect(out[2]).toEqual({ id: 'bitcoin', symbol: 'BTC', price: '$90000.00', change: null })
    expect(out[3]).toEqual({ id: 'ethereum', symbol: 'ETH', price: '$3000.00', change: 1 })
    expect(out[4]).toEqual({ id: 'jupiter-exchange-solana', symbol: 'JUP', price: null, change: null })
    expect(coinRowsFrom([], null, fmt).every((r) => r.price === null)).toBe(true)
  })

  it('turns the same answer into a simple price map for the Circle tile', () => {
    const p = simplePriceFrom(rows)
    expect(p['usd-coin']).toEqual({ usd: 1, usd_24h_change: 0.01 })
    expect(p.bitcoin).toEqual({ usd: 90000 })
    expect(Object.keys(p)).toHaveLength(4)
  })
})
