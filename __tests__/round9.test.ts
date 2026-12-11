import {
  addTombstone,
  freshAddedEvents,
  mergeSync,
  removeTombstone,
  SyncedCircle,
  withoutDeleted,
} from '@/lib/circle/sync'
import { balanceIncreases, formatReceived, makeSnapshot, receivedNotice, SOL_KEY } from '@/lib/balances'
import { portfolioLine, topHoldings } from '@/lib/portfolio-chart'
import { circleEventRow, upcomingCircleEvents } from '@/lib/circle/rounds'
import { membersLine, weekdayDay } from '@/lib/circle/summary'
import { safeInviteLinks } from '@/lib/circle/invite'
import { routeForAppUrl } from '@/lib/deeplink'
import { priceValue } from '@/lib/live'
import { migrateSettings } from '@/lib/settings'
import { keys, makeCircle } from './fixtures'

const [A, B, C] = keys
const synced = (members: string[], id = 'abc123xyz0', host = A): SyncedCircle => ({
  circle: makeCircle({ id, members }),
  host,
  version: 1,
  updatedAt: 1,
  profiles: {},
  activity: [],
})

describe('deleting a Circle sticks', () => {
  it('a deleted Circle is not brought back by sync, with no events', () => {
    const r = mergeSync([], { abc123xyz0: [A, B] }, [synced([A, B, C])], B, ['abc123xyz0'])
    expect(r.circles).toEqual([])
    expect(r.events).toEqual([])
    expect(r.known.abc123xyz0).toBeUndefined()
  })

  it('a deleted Circle still on the phone is dropped, other Circles still sync', () => {
    const local = [makeCircle({ members: [A, B] }), makeCircle({ id: 'other00000', members: [A, B] })]
    const r = mergeSync(local, {}, [synced([A, B]), synced([A, B], 'other00000')], B, ['abc123xyz0'])
    expect(r.circles.map((c) => c.id)).toEqual(['other00000'])
  })

  it('without tombstones a server Circle is (re)added, which is why delete needs one', () => {
    const r = mergeSync([], { abc123xyz0: [A, B] }, [synced([A, B])], B)
    expect(r.circles).toHaveLength(1)
  })

  it('tombstone list: add once, remove on re-join, filter lists', () => {
    let t = addTombstone([], 'x')
    t = addTombstone(t, 'x')
    expect(t).toEqual(['x'])
    expect(withoutDeleted([{ id: 'x' }, { id: 'y' }], t)).toEqual([{ id: 'y' }])
    expect(removeTombstone(t, 'x')).toEqual([])
    expect(addTombstone(['a', 'b', 'c'], 'd', 3)).toEqual(['b', 'c', 'd'])
  })
})

describe('"You were added" fires once per Circle', () => {
  it('drops added events already announced or deleted, keeps joins', () => {
    const r = mergeSync([], {}, [synced([A, B]), synced([A, B], 'other00000')], B)
    expect(r.events.filter((e) => e.kind === 'added')).toHaveLength(2)
    const fresh = freshAddedEvents(r.events, ['abc123xyz0'])
    expect(fresh).toHaveLength(1)
    expect(freshAddedEvents(r.events, [], ['other00000', 'abc123xyz0'])).toEqual([])
    const joined = [{ kind: 'joined' as const, circle: makeCircle(), who: C }]
    expect(freshAddedEvents(joined, ['abc123xyz0'])).toEqual(joined)
  })
})

describe('money received', () => {
  const W = A
  it('no alert on the first check or for another wallet', () => {
    const next = makeSnapshot(W, 5_000_000, [])
    expect(balanceIncreases(null, next)).toEqual([])
    expect(balanceIncreases(makeSnapshot(B, 0, []), next)).toEqual([])
  })

  it('alerts on SOL and token increases, never on decreases', () => {
    const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
    const prev = makeSnapshot(W, 1_000_000_000, [{ mint, amountRaw: '2000000', decimals: 6 }])
    const next = makeSnapshot(W, 1_005_000_000, [{ mint, amountRaw: '1000000', decimals: 6 }])
    const inc = balanceIncreases(prev, next)
    expect(inc).toEqual([{ key: SOL_KEY, amount: 0.005, decimals: 9 }])
    expect(receivedNotice(inc[0], 'SOL').title).toBe('+0.005 SOL just landed 💸')
  })

  it('a new token counts from zero, and big raw amounts stay exact', () => {
    const mint = 'Mint111111111111111111111111111111111111111'
    const prev = makeSnapshot(W, 0, [])
    const next = makeSnapshot(W, 0, [{ mint, amountRaw: '123456789012345678', decimals: 9 }])
    const inc = balanceIncreases(prev, next)
    expect(inc).toHaveLength(1)
    expect(inc[0].amount).toBeCloseTo(123456789.012345678, 3)
  })

  it('adds up several accounts of one mint', () => {
    const mint = 'Mint111111111111111111111111111111111111111'
    const s = makeSnapshot(W, 0, [
      { mint, amountRaw: '5', decimals: 2 },
      { mint, amountRaw: '7', decimals: 2 },
    ])
    expect(s.balances[mint].raw).toBe('12')
  })

  it('formats small and large amounts without float noise', () => {
    expect(formatReceived(0.005)).toBe('0.005')
    expect(formatReceived(0.1 + 0.2)).toBe('0.3')
    expect(formatReceived(12.5)).toBe('12.5')
    expect(formatReceived(0.00001234)).toBe('0.0000123')
    expect(formatReceived(1250)).toBe('1,250')
  })

  it('the Money received switch defaults on and survives a reload', () => {
    const d = migrateSettings({}, { moneyAlerts: true } as any)
    expect(d.moneyAlerts).toBe(true)
    expect(migrateSettings({ moneyAlerts: false }, { moneyAlerts: true } as any).moneyAlerts).toBe(false)
  })

  it('the alert opens Profile holdings', () => {
    expect(routeForAppUrl('teza8://profile')).toBe('/profile')
  })
})

describe('wallet value line', () => {
  const sol = [100, 110, 120, 130]
  it('is amount × real prices summed, flat for coins with no line', () => {
    const l = portfolioLine(
      [
        { coinId: 'solana', amount: 2, valueUsd: 260 },
        { coinId: 'mint:abc', amount: 5, valueUsd: 10 },
      ],
      { solana: sol },
    )!
    expect(l.values).toEqual([210, 230, 250, 270])
    expect(l.changeUsd).toBe(60)
    expect(l.covered).toBeCloseTo(260 / 270)
  })

  it('aligns lines of different lengths on their newest point', () => {
    const l = portfolioLine(
      [
        { coinId: 'a', amount: 1, valueUsd: 3 },
        { coinId: 'b', amount: 1, valueUsd: 30 },
      ],
      { a: [1, 2, 3], b: [10, 20, 30, 40].slice(1) },
    )!
    expect(l.values).toEqual([21, 32, 43])
  })

  it('24h uses the last 25 hourly points', () => {
    const long = Array.from({ length: 168 }, (_, i) => i + 1)
    const l = portfolioLine([{ coinId: 'a', amount: 1, valueUsd: 168 }], { a: long }, '24h')!
    expect(l.values).toHaveLength(25)
    expect(l.values[24]).toBe(168)
  })

  it('no chart rather than a made-up one when nothing has a price line', () => {
    expect(portfolioLine([{ coinId: 'mint:x', amount: 1, valueUsd: 5 }], {})).toBeNull()
    expect(portfolioLine([], {})).toBeNull()
  })

  it('top holdings by value', () => {
    const t = topHoldings(
      [
        { symbol: 'A', amount: 1, valueUsd: 1 },
        { symbol: 'B', amount: 1, valueUsd: 9 },
        { symbol: 'C', amount: 0, valueUsd: 50 },
        { symbol: 'D', amount: 1, valueUsd: 5 },
      ],
      2,
    )
    expect(t.map((h) => h.symbol)).toEqual(['B', 'D'])
  })
})

describe('Home dated Circle rows', () => {
  const now = new Date('2026-12-11T12:00:00Z')
  it('one row per Circle, soonest first', () => {
    const c1 = makeCircle({ id: 'one0000000', name: 'One', startDate: '2026-12-14', members: [A, B] })
    const c2 = makeCircle({ id: 'two0000000', name: 'Two', startDate: '2026-12-12', members: [B, A] })
    const evs = upcomingCircleEvents([c1, c2, makeCircle({ id: 'nope000000', members: [B, C] })], A, now)
    expect(evs.map((e) => e.circleName)).toEqual(['Two', 'One'])
  })

  it('day tile, title, subline and button', () => {
    const c = makeCircle({ name: 'Weekend', startDate: '2026-12-12', members: [B, A], amountUsd: 5 })
    const [ev] = upcomingCircleEvents([c], A, now)
    const row = circleEventRow(ev, now)
    expect(row).toEqual({
      weekday: 'SAT',
      day: '12',
      title: 'Pay $5.00 to Weekend',
      subtitle: 'Round 1 · $5.00 share · tomorrow',
      action: 'pay',
    })
  })

  it('a $0 Circle never offers Pay now or shows $0.00', () => {
    const c = makeCircle({ name: 'S', startDate: '2026-12-12', members: [A, B], amountUsd: 0 })
    const row = circleEventRow(upcomingCircleEvents([c], A, now)[0], now)
    expect(row.title).toBe('Your turn to collect from S')
    expect(row.subtitle).toBe('Round 1 · no contribution set · tomorrow')
    expect(row.action).toBe('view')
  })
})

describe('Circle screen helpers', () => {
  it('header and payout date lines', () => {
    expect(membersLine(makeCircle({ members: [A, B, C] }))).toBe('3 members · weekly')
    expect(membersLine(makeCircle({ members: [A], cadence: 'biweekly' }))).toBe('1 member · every 2 weeks')
    expect(weekdayDay(new Date('2026-12-14T00:00:00Z'))).toBe('Mon, Dec 14')
  })

  it('invite links never throw (a $0 Circle from an older build just has none)', () => {
    expect(safeInviteLinks(makeCircle({ amountUsd: 0 }), 'https://x.workers.dev')).toBeNull()
    const ok = safeInviteLinks(makeCircle({ members: [A, B] }), 'https://x.workers.dev/')!
    expect(ok.invite.startsWith('teza8://join?')).toBe(true)
    expect(ok.share.startsWith('https://x.workers.dev/join?')).toBe(true)
  })
})

describe('price tick flash', () => {
  it('reads the number out of a formatted price', () => {
    expect(priceValue('$1,234.56')).toBe(1234.56)
    expect(priceValue('$0.000012')).toBe(0.000012)
    expect(priceValue('—')).toBeNull()
  })
})
