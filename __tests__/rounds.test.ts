import {
  currentRound,
  daysUntil,
  fromBaseUnits,
  payersForRound,
  payoutRoundFor,
  potUsd,
  recipientForRound,
  roundDueDate,
  toBaseUnits,
} from '@/lib/circle/rounds'
import { keys, makeCircle } from './fixtures'

describe('circle round math', () => {
  const c = makeCircle()

  it('computes due dates per cadence', () => {
    expect(roundDueDate(c, 1).toISOString()).toBe('2026-12-07T00:00:00.000Z')
    expect(roundDueDate(c, 3).toISOString()).toBe('2026-12-21T00:00:00.000Z')
    expect(roundDueDate({ ...c, cadence: 'biweekly' }, 2).toISOString()).toBe('2026-12-21T00:00:00.000Z')
    expect(() => roundDueDate(c, 0)).toThrow()
  })

  it('reports not started before the start date', () => {
    const r = currentRound(c, new Date('2026-12-06T12:00:00Z'))
    expect(r.stage).toBe('not_started')
    expect(r.round).toBe(1)
    expect(r.recipient).toBe(keys[0])
    expect(r.nextRound).toBeNull()
  })

  it('tracks the active round and next collector', () => {
    const r = currentRound(c, new Date('2026-12-15T09:00:00Z'))
    expect(r.stage).toBe('active')
    expect(r.round).toBe(2)
    expect(r.recipient).toBe(keys[1])
    expect(r.nextRound).toBe(3)
    expect(r.nextRecipient).toBe(keys[2])
    expect(r.nextDueDate?.toISOString()).toBe('2026-12-21T00:00:00.000Z')
  })

  it('starts a round exactly on its due date', () => {
    expect(currentRound(c, new Date('2026-12-14T00:00:00Z')).round).toBe(2)
    expect(currentRound(c, new Date('2026-12-13T23:59:59Z')).round).toBe(1)
  })

  it('marks the circle completed after the last round', () => {
    const r = currentRound(c, new Date('2027-02-01T00:00:00Z'))
    expect(r.stage).toBe('completed')
    expect(r.round).toBe(4)
    expect(r.nextRound).toBeNull()
  })

  it('pot, payers and payout round', () => {
    expect(potUsd(c)).toBe(30)
    expect(potUsd({ ...c, amountUsd: 0.1 })).toBe(0.3)
    expect(payersForRound(c, 2)).toEqual([keys[0], keys[2], keys[3]])
    expect(recipientForRound(c, 4)).toBe(keys[3])
    expect(() => recipientForRound(c, 5)).toThrow()
    expect(payoutRoundFor(c, keys[2])).toBe(3)
    expect(payoutRoundFor(c, 'nobody')).toBeNull()
  })

  it('converts base units without float drift', () => {
    expect(toBaseUnits(10, 6)).toBe(10_000_000n)
    expect(toBaseUnits(0.1, 6)).toBe(100_000n)
    expect(toBaseUnits(1.234567, 6)).toBe(1_234_567n)
    expect(toBaseUnits(5, 0)).toBe(5n)
    expect(fromBaseUnits('12500000', 6)).toBe(12.5)
    expect(() => toBaseUnits(-1, 6)).toThrow()
  })

  it('counts calendar days', () => {
    expect(daysUntil(new Date('2026-12-07T00:00:00Z'), new Date('2026-12-06T23:00:00Z'))).toBe(1)
    expect(daysUntil(new Date('2026-12-07T00:00:00Z'), new Date('2026-12-07T10:00:00Z'))).toBe(0)
  })

  it('rejects circles with no members', () => {
    expect(() => currentRound(makeCircle({ members: [] }))).toThrow()
  })
})

describe('next events', () => {
  const { nextCircleEvent, nextPayout } = require('@/lib/circle/rounds')
  const a = makeCircle()
  const b = makeCircle({ id: 'zzz999yyy0', name: 'Work', startDate: '2026-12-10', members: [keys[2], keys[0]] })

  it('finds the soonest pay or collect event', () => {
    const ev = nextCircleEvent([a, b], keys[0], new Date('2026-12-06T10:00:00Z'))
    expect(ev).toMatchObject({ circleId: a.id, round: 1, kind: 'collect', amountUsd: 30 })
    const ev2 = nextCircleEvent([a, b], keys[0], new Date('2026-12-08T10:00:00Z'))
    expect(ev2).toMatchObject({ circleId: b.id, round: 1, kind: 'pay', amountUsd: 10 })
  })

  it('ignores circles the member is not in and finished circles', () => {
    expect(nextCircleEvent([b], keys[1], new Date('2026-12-06T00:00:00Z'))).toBeNull()
    expect(nextCircleEvent([a], keys[0], new Date('2027-06-01T00:00:00Z'))).toBeNull()
  })

  it('finds the next payout', () => {
    expect(nextPayout([a, b], keys[0], new Date('2026-12-08T00:00:00Z'))).toMatchObject({ circleId: b.id, round: 2 })
    expect(nextPayout([a], keys[3], new Date('2026-12-08T00:00:00Z'))).toMatchObject({
      round: 4,
      date: new Date('2026-12-28T00:00:00Z'),
    })
  })
})

describe('circleEventText', () => {
  const { circleEventText } = require('@/lib/circle/rounds')
  it('names the amount when a share is set', () => {
    expect(circleEventText({ kind: 'collect', amountUsd: 60 })).toBe('You collect a $60.00 payout')
    expect(circleEventText({ kind: 'pay', amountUsd: 20 })).toBe('Pay your $20.00 share')
  })
  it('never shows a $0.00 payout', () => {
    expect(circleEventText({ kind: 'collect', amountUsd: 0 })).toBe('Your turn to collect · no contribution set')
    expect(circleEventText({ kind: 'pay', amountUsd: 0 })).toBe('No contribution set')
  })
})
