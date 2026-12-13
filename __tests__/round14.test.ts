import {
  cadenceDays,
  cadenceFromDays,
  cadenceLabel,
  cadencePer,
  cadenceWords,
  isCadence,
  isCustomCadence,
} from '@/lib/circle/types'
import { roundDueDate, currentRound } from '@/lib/circle/rounds'
import { buildInviteUrl, decodeInvite, encodeInvite, validateCircle } from '@/lib/circle/invite'
import { cleanSchedule, describeEvent, hideRequest, parseSynced } from '@/lib/circle/sync'
import { applyHostEdit } from '@/lib/circle/edit'
import { membersLine } from '@/lib/circle/summary'
import { plannedReminders } from '@/lib/circle/reminders'
import {
  addDaysIso,
  cadenceFromForm,
  checkFirstRound,
  choiceOf,
  friendlyDate,
  parseCustomDays,
  relativeDay,
} from '@/lib/circle/form'
import { actionCardText, actionToIntent } from '@/lib/ai'
import type { PredRound } from '@/lib/predict'
import {
  finishedRounds,
  HISTORY_PREVIEW,
  historyRow,
  liveRounds,
  visibleHistory,
  whenLabel,
} from '@/lib/predict-history'
import { keys, makeCircle } from './fixtures'

const [A, B, C] = keys
const ymd = (d: Date) => d.toISOString().slice(0, 10)

describe('custom cadence', () => {
  it('reads weekly, biweekly and d1..d365', () => {
    expect(cadenceDays('weekly')).toBe(7)
    expect(cadenceDays('biweekly')).toBe(14)
    expect(cadenceDays('d3')).toBe(3)
    expect(cadenceDays('d365')).toBe(365)
    for (const bad of ['d0', 'd366', 'd03', 'monthly', '', null, 3]) expect(cadenceDays(bad)).toBeNull()
    expect(isCadence('d30')).toBe(true)
    expect(isCustomCadence('d30')).toBe(true)
    expect(isCustomCadence('weekly')).toBe(false)
  })

  it('stores 7 and 14 days as weekly and biweekly, rejects out of range', () => {
    expect(cadenceFromDays(3)).toBe('d3')
    expect(cadenceFromDays(7)).toBe('weekly')
    expect(cadenceFromDays(14)).toBe('biweekly')
    expect(() => cadenceFromDays(0)).toThrow()
    expect(() => cadenceFromDays(366)).toThrow()
    expect(() => cadenceFromDays(2.5)).toThrow()
  })

  it('labels in plain words', () => {
    expect(cadenceLabel('weekly')).toBe('Weekly')
    expect(cadenceLabel('biweekly')).toBe('Every 2 weeks')
    expect(cadenceLabel('d1')).toBe('Daily')
    expect(cadenceLabel('d3')).toBe('Every 3 days')
    expect(cadenceWords('d30')).toBe('every 30 days')
    expect(cadencePer('weekly')).toBe('a week')
    expect(cadencePer('d1')).toBe('a day')
    expect(cadencePer('d3')).toBe('every 3 days')
    expect(membersLine(makeCircle({ cadence: 'd3' }))).toBe('4 members · every 3 days')
  })

  it('round dates step by the custom number of days', () => {
    const c = makeCircle({ cadence: 'd3', startDate: '2026-12-07' })
    expect(ymd(roundDueDate(c, 1))).toBe('2026-12-07')
    expect(ymd(roundDueDate(c, 2))).toBe('2026-12-10')
    expect(ymd(roundDueDate(c, 4))).toBe('2026-12-16')
    const m = makeCircle({ cadence: 'd30', startDate: '2026-01-01' })
    expect(ymd(roundDueDate(m, 2))).toBe('2026-01-31')
    // Round 2 of a 3-day Circle runs Dec 10 to Dec 13.
    expect(currentRound(c, new Date('2026-12-11T12:00:00Z'))).toMatchObject({ round: 2 })
    expect(currentRound(c, new Date('2026-12-30T00:00:00Z')).stage).toBe('completed')
  })

  it('weekly and biweekly Circles keep their dates', () => {
    const w = makeCircle({ cadence: 'weekly', startDate: '2026-12-07' })
    const b = makeCircle({ cadence: 'biweekly', startDate: '2026-12-07' })
    expect(ymd(roundDueDate(w, 2))).toBe('2026-12-14')
    expect(ymd(roundDueDate(b, 2))).toBe('2026-12-21')
  })

  it('reminders follow the custom schedule', () => {
    const c = makeCircle({ cadence: 'd3', startDate: '2026-12-20' })
    const r = plannedReminders(c, B, new Date('2026-12-01T00:00:00Z'))
    const collect = r.find((x) => x.id.endsWith(':collect'))!
    expect(collect.date.toISOString()).toBe('2026-12-23T09:00:00.000Z')
    const due3 = r.find((x) => x.id === `${c.id}:3:due`)!
    expect(due3.date.toISOString()).toBe('2026-12-25T09:00:00.000Z')
  })

  it('invites carry a custom cadence and old invites still decode', () => {
    const c = makeCircle({ cadence: 'd3' })
    expect(validateCircle(c)).toEqual([])
    expect(decodeInvite(encodeInvite(c)).cadence).toBe('d3')
    expect(buildInviteUrl(c)).toContain('join?v=2&d=')
    expect(decodeInvite(encodeInvite(makeCircle())).cadence).toBe('weekly')
    expect(validateCircle(makeCircle({ cadence: 'd400' as never })).join()).toMatch(/How often/)
  })

  it('sync accepts custom cadences in the Circle and its schedule', () => {
    const s = parseSynced({ circle: makeCircle({ cadence: 'd10' }), host: A, version: 1, profiles: {}, activity: [] })
    expect(s?.circle.cadence).toBe('d10')
    expect(parseSynced({ circle: makeCircle({ cadence: 'monthly' as never }), host: A })).toBeNull()
    expect(
      cleanSchedule([
        { from: 1, amountUsd: 1, cadence: 'weekly', date: '2026-12-01' },
        { from: 2, amountUsd: 1, cadence: 'd5', date: '2026-12-10' },
      ]),
    ).toHaveLength(2)
    const ev = describeEvent({ kind: 'added', circle: makeCircle({ cadence: 'd3' }), by: A }, () => 'Sam')
    expect(ev.body).toContain('every 3 days Circle')
  })

  it('host edit can switch to custom days and back', () => {
    const now = new Date('2026-12-01T00:00:00Z')
    const c = makeCircle({ startDate: '2026-12-07' })
    const d = applyHostEdit(c, { cadence: 'd3' }, now)
    expect(d.cadence).toBe('d3')
    expect(ymd(roundDueDate(d, 2))).toBe('2026-12-10')
    expect(applyHostEdit(d, { cadence: 'weekly' }, now).cadence).toBe('weekly')
    expect(() => applyHostEdit(c, { cadence: 'd0' as never }, now)).toThrow(/1 to 365/)
    // Mid-Circle: round 1 keeps weekly, later rounds go every 3 days.
    const mid = applyHostEdit(c, { cadence: 'd3', nextDate: '2026-12-15' }, new Date('2026-12-08T00:00:00Z'))
    expect(mid.schedule?.map((s) => s.cadence)).toEqual(['weekly', 'd3'])
    expect(ymd(roundDueDate(mid, 3))).toBe('2026-12-18')
  })

  it('Ask create-Circle action keeps a custom cadence', () => {
    expect(actionToIntent({ type: 'create_circle', name: 'Gym', amountUsd: 5, cadence: 'd3' })).toEqual({
      type: 'create_circle',
      name: 'Gym',
      amountUsd: 5,
      cadence: 'd3',
    })
    expect(actionToIntent({ type: 'create_circle', name: 'Gym', amountUsd: 5, cadence: 'junk' })).toMatchObject({
      cadence: 'weekly',
    })
    const card = actionCardText({ type: 'create_circle', name: 'Gym', amountUsd: 5, cadence: 'd3' })
    expect(card?.detail).toMatch(/^\$5\.00 every 3 days per member/)
  })
})

describe('New Circle form helpers', () => {
  it('custom days box', () => {
    expect(parseCustomDays('3')).toEqual({ days: 3 })
    expect(parseCustomDays(' 365 ')).toEqual({ days: 365 })
    expect('error' in parseCustomDays('0')).toBe(true)
    expect('error' in parseCustomDays('366')).toBe(true)
    expect('error' in parseCustomDays('')).toBe(true)
    expect('error' in parseCustomDays('2.5')).toBe(true)
    expect(cadenceFromForm('custom', '30')).toEqual({ cadence: 'd30' })
    expect(cadenceFromForm('custom', '7')).toEqual({ cadence: 'weekly' })
    expect(cadenceFromForm('biweekly', '')).toEqual({ cadence: 'biweekly' })
    expect(choiceOf('d3')).toEqual({ choice: 'custom', days: '3' })
    expect(choiceOf('weekly')).toEqual({ choice: 'weekly', days: '' })
  })

  it('first round date stepper', () => {
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDaysIso('2026-03-01', -1)).toBe('2026-02-28')
    expect(friendlyDate('2026-12-15')).toBe('Tue, Dec 15, 2026')
    expect(relativeDay('2026-12-15', '2026-12-14')).toBe('Tomorrow')
    expect(relativeDay('2026-12-14', '2026-12-14')).toBe('Today')
    expect(relativeDay('2026-12-19', '2026-12-14')).toBe('In 5 days')
    expect(checkFirstRound('2026-12-15', '2026-12-14')).toBeNull()
    expect(checkFirstRound('2026-12-13', '2026-12-14')).toMatch(/today or a later/)
    expect(checkFirstRound('2026-02-30', '2026-01-01')).toMatch(/valid/)
    expect(checkFirstRound('15/12/2026', '2026-12-14')).toMatch(/valid/)
    expect(checkFirstRound('2028-12-15', '2026-12-14')).toMatch(/next year/)
  })
})

describe('Circle delete opens no wallet', () => {
  it('the hide request carries no signature', () => {
    const body = hideRequest('fam00001', A, 1_800_000_000_123)
    expect(body).toEqual({ id: 'fam00001', address: A, ts: 1_800_000_000 })
    expect('sig' in body).toBe(false)
  })
})

describe('Predict history', () => {
  const T = 1_800_000_000
  const base = (over: Partial<PredRound>): PredRound => ({
    id: 'r',
    circleId: 'c',
    asset: 'btc',
    coin: 'sol',
    coingeckoId: 'bitcoin',
    createdAt: T,
    lock: T + 150,
    end: T + 300,
    status: 'settled',
    pot: 0.004,
    potUsdc: 0,
    entries: [
      { player: A, guess: 100, stake: 0.002, signature: 's1' } as never,
      { player: B, guess: 120, stake: 0.002, signature: 's2' } as never,
    ],
    settled: { kind: 'paid', priceUsd: 101, winners: [A], signature: 'sigpay' },
    ...over,
  })
  const name = (a: string) => (a === A ? 'Ada' : a === B ? 'Ben' : 'Cy')

  it('one line per round: won, someone else won, refunded', () => {
    const won = historyRow(base({}), A, name, 'UTC')
    expect(won.result).toBe('Won 0.004 SOL')
    expect(won.tone).toBe('win')
    expect(won.when).toBe(whenLabel(T + 300, 'UTC'))
    expect(won.finalPrice).toBe('Final BTC price $101.00')
    expect(won.guesses.map((g) => [g.name, g.won])).toEqual([
      ['You', true],
      ['Ben', false],
    ])
    expect(won.signature).toBe('sigpay')
    expect(historyRow(base({}), B, name).result).toBe('Ada won 0.004 SOL')
    const refund = historyRow(
      base({
        entries: [{ player: C, guess: 1, stake: 0.002, signature: 's3' } as never],
        settled: { kind: 'refund', priceUsd: null, winners: [], signature: 'sigref' },
      }),
      A,
      name,
    )
    expect(refund.result).toBe('Refunded')
    expect(refund.tone).toBe('refund')
    expect(refund.guesses[0].won).toBe(false)
  })

  it('when label is short', () => {
    expect(whenLabel(Date.UTC(2026, 11, 13, 21, 41) / 1000, 'UTC')).toBe('Dec 13, 9:41 PM')
  })

  it('splits live and finished, newest first, latest 5 unless Show all', () => {
    const rounds = Array.from({ length: 8 }, (_, i) => base({ id: `r${i}`, createdAt: T + i * 600 }))
    rounds.push(base({ id: 'live', status: 'open', settled: null, createdAt: T + 9999 }))
    expect(liveRounds(rounds).map((r) => r.id)).toEqual(['live'])
    const fin = finishedRounds(rounds)
    expect(fin[0].id).toBe('r7')
    expect(fin).toHaveLength(8)
    expect(visibleHistory(fin, false)).toHaveLength(HISTORY_PREVIEW)
    expect(visibleHistory(fin, true)).toHaveLength(8)
    // A round opened from an alert stays reachable even when it is older than the latest 5.
    expect(visibleHistory(fin, false, 'r0').map((r) => r.id)).toContain('r0')
  })
})
