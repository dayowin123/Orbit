import { plannedReminders } from '@/lib/circle/reminders'
import { keys, makeCircle } from './fixtures'

describe('reminder planning', () => {
  const c = makeCircle()
  it('plans due-tomorrow reminders and a collect-day reminder', () => {
    const r = plannedReminders(c, keys[1], new Date('2026-12-01T00:00:00Z'))
    expect(r.map((x) => x.id)).toEqual([`${c.id}:1:due`, `${c.id}:2:collect`, `${c.id}:3:due`, `${c.id}:4:due`])
    expect(r[0].date.toISOString()).toBe('2026-12-06T09:00:00.000Z')
    expect(r[1].date.toISOString()).toBe('2026-12-14T09:00:00.000Z')
    expect(r[1].body).toContain('$30.00')
    expect(r[0].body).toContain('$10.00 share')
  })
  it('skips past reminders and non-members', () => {
    expect(plannedReminders(c, keys[1], new Date('2026-12-20T10:00:00Z')).map((x) => x.id)).toEqual([`${c.id}:4:due`])
    expect(plannedReminders(c, 'stranger')).toEqual([])
  })
  it('uses contact labels', () => {
    const r = plannedReminders(c, keys[1], new Date('2026-12-01T00:00:00Z'), (a) => (a === keys[0] ? 'Mama' : 'x'))
    expect(r[0].body).toContain('to Mama')
  })
})
