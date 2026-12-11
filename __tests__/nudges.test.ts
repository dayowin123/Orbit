import {
  canSendOn,
  correctStreak,
  countOnDay,
  eligibleCategories,
  generateNudge,
  inQuietHours,
  MAX_PER_DAY,
  NudgeCategory,
  NudgeInput,
  randomFireTime,
  recentTemplates,
  SentNudge,
  shouldPlan,
  templateCount,
  TEMPLATE_MEMORY,
  trimHistory,
} from '@/lib/nudges'

/** Local time on 2026-12-11 (month is 0-based). */
const local = (h: number, m = 0, day = 11) => new Date(2026, 11, day, h, m).getTime()

/** Deterministic pseudo-random sequence. */
function seeded(seed = 1) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

const BASE: NudgeInput = {
  now: local(10),
  coins: [
    { id: 'solana', symbol: 'SOL', name: 'Solana', price: 148.2, change24h: 4.2 },
    { id: 'seeker', symbol: 'SKR', name: 'Seeker', price: 0.0412, change24h: -1.1 },
    { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', price: 97000, change24h: 0.4 },
    { id: 'ethereum', symbol: 'ETH', name: 'Ethereum', price: 3500, change24h: -0.8 },
  ],
  circles: [{ id: 'c1', name: 'Fam' }],
  nextEvent: null,
  openRound: null,
  streak: null,
  lastOpenedAt: null,
}

const calm = BASE.coins.map((c) => ({ ...c, change24h: 0.5 }))

describe('smart nudges: timing', () => {
  it('knows quiet hours (22:00-08:00 local)', () => {
    expect(inQuietHours(local(22))).toBe(true)
    expect(inQuietHours(local(3))).toBe(true)
    expect(inQuietHours(local(7, 59))).toBe(true)
    expect(inQuietHours(local(8))).toBe(false)
    expect(inQuietHours(local(21, 59))).toBe(false)
  })

  it('picks random fire times that never land in quiet hours', () => {
    const rand = seeded(7)
    for (let h = 0; h < 24; h++) {
      for (const m of [0, 30, 50]) {
        const now = local(h, m)
        for (let i = 0; i < 20; i++) {
          const t = randomFireTime(now, rand)
          expect(inQuietHours(t)).toBe(false)
          expect(t).toBeGreaterThan(now)
          // within the next day
          expect(t - now).toBeLessThan(36 * 3_600_000)
        }
      }
    }
  })

  it('varies the time and moves late-night plans to the next morning', () => {
    const r = seeded(5)
    const times = new Set(Array.from({ length: 20 }, () => randomFireTime(local(12), r)))
    expect(times.size).toBeGreaterThan(5)
    const late = randomFireTime(local(21, 50), seeded(3))
    expect(new Date(late).getDate()).toBe(12)
    expect(new Date(late).getHours()).toBeGreaterThanOrEqual(8)
    expect(new Date(late).getHours()).toBeLessThan(11)
    const early = randomFireTime(local(3), seeded(3))
    expect(new Date(early).getDate()).toBe(11)
    expect(new Date(early).getHours()).toBeGreaterThanOrEqual(8)
  })

  it('caps nudges at two per local day and skips quiet hours', () => {
    const h: SentNudge[] = [{ at: local(9), cat: 'market', tpl: 'm1' }]
    expect(countOnDay(h, local(15))).toBe(1)
    expect(canSendOn(h, local(15))).toBe(true)
    h.push({ at: local(13), cat: 'predict', tpl: 'p3' })
    expect(MAX_PER_DAY).toBe(2)
    expect(canSendOn(h, local(15))).toBe(false)
    expect(canSendOn(h, local(9, 0, 12))).toBe(true)
    expect(canSendOn([], local(23))).toBe(false)
  })

  it('plans at most every 3 hours', () => {
    expect(shouldPlan(local(10), null)).toBe(true)
    expect(shouldPlan(local(12), local(10))).toBe(false)
    expect(shouldPlan(local(13), local(10))).toBe(true)
    // clock moved backwards: plan again
    expect(shouldPlan(local(9), local(10))).toBe(true)
  })
})

describe('smart nudges: what to say', () => {
  it('has at least 8 templates per category', () => {
    const cats: NudgeCategory[] = ['market', 'predict', 'circle-invite', 'circle-update', 'streak', 'comeback']
    for (const c of cats) expect(templateCount(c)).toBeGreaterThanOrEqual(8)
  })

  it('puts a big market move (>= 3%) first, with live numbers and the coin link', () => {
    const n = generateNudge(BASE, [], local(14), seeded(2))!
    expect(n.cat).toBe('market')
    expect(n.path).toBe('coin/solana')
    expect(n.key).toBe('solana')
    expect(n.body).toMatch(/SOL|Solana/)
    expect(n.body).toMatch(/4\.2%/)
    expect(n.title.length).toBeGreaterThan(0)
  })

  it('does not nudge the same coin twice within 12 hours', () => {
    const h: SentNudge[] = [{ at: local(8), cat: 'market', tpl: 'm2', key: 'solana' }]
    const opts = eligibleCategories(BASE, h, local(14))
    expect(opts.find((o) => o.cat === 'market')).toBeUndefined()
  })

  it('still allows a big move on a day the app was opened, but no generic nudges', () => {
    const opened = { ...BASE, lastOpenedAt: local(9) }
    const cats = eligibleCategories(opened, [], local(14)).map((o) => o.cat)
    expect(cats).toEqual(['market'])
    const calmDay = eligibleCategories({ ...opened, coins: calm }, [], local(14))
    expect(calmDay).toEqual([])
    // opened yesterday: generic ones come back for today
    const yesterday = eligibleCategories({ ...BASE, coins: calm, lastOpenedAt: local(20, 0, 10) }, [], local(14))
    expect(yesterday.map((o) => o.cat)).toEqual(expect.arrayContaining(['predict', 'circle-invite']))
  })

  it('only uses Circle, round and streak copy when that data is real', () => {
    const plain = eligibleCategories({ ...BASE, coins: calm }, [], local(14)).map((o) => o.cat)
    expect(plain).not.toContain('circle-update')
    expect(plain).not.toContain('streak')
    const rich: NudgeInput = {
      ...BASE,
      coins: calm,
      nextEvent: { circleId: 'c1', circleName: 'Fam', kind: 'pay', days: 1, amountUsd: 20 },
      streak: { count: 3, circleId: 'c1' },
      openRound: { circleId: 'c1', circleName: 'Fam', asset: 'sol' },
    }
    const opts = eligibleCategories(rich, [], local(14))
    const update = opts.find((o) => o.cat === 'circle-update')!
    expect(update.path).toBe('circle/c1')
    const streakNudge = generateNudge({ ...rich, nextEvent: null }, [], local(14), () => 0.1)!
    expect(streakNudge.cat).toBe('streak')
    expect(streakNudge.body).toMatch(/3/)
    // a far-off Circle event is not nudged
    const far = eligibleCategories({ ...rich, nextEvent: { ...rich.nextEvent!, days: 9 } }, [], local(14))
    expect(far.find((o) => o.cat === 'circle-update')).toBeUndefined()
  })

  it('never claims a round is open when none is', () => {
    for (let i = 1; i < 60; i++) {
      const n = generateNudge({ ...BASE, coins: calm }, [], local(14), seeded(i))
      if (n?.cat === 'predict') expect(n.body).not.toMatch(/is open|already calling/)
    }
  })

  it('come-back nudges need a couple of days away', () => {
    const away = { ...BASE, coins: calm, lastOpenedAt: local(10, 0, 8) }
    expect(eligibleCategories(away, [], local(14)).map((o) => o.cat)).toContain('comeback')
    const recent = { ...BASE, coins: calm, lastOpenedAt: local(20, 0, 10) }
    expect(eligibleCategories(recent, [], local(14)).map((o) => o.cat)).not.toContain('comeback')
  })

  it('varies the copy and does not repeat a template within the last 10 sent', () => {
    let history: SentNudge[] = []
    const rand = seeded(11)
    const bodies = new Set<string>()
    const input: NudgeInput = { ...BASE, coins: calm, lastOpenedAt: local(10, 0, 1) }
    for (let i = 0; i < 24; i++) {
      const at = local(12) + i * 3_600_000
      const n = generateNudge({ ...input, now: at }, history, at, rand)!
      expect(recentTemplates(history).has(n.tpl)).toBe(false)
      bodies.add(n.body)
      history = trimHistory([...history, { at, cat: n.cat, tpl: n.tpl, key: n.key }])
    }
    expect(bodies.size).toBeGreaterThan(12)
    expect(TEMPLATE_MEMORY).toBe(10)
    expect(history.length).toBeLessThanOrEqual(30)
  })

  it('counts a streak of correct calls from settled rounds the user entered', () => {
    const me = 'ME'
    const r = (end: number, win: boolean, kind: 'paid' | 'refund' = 'paid', entered = true) => ({
      end,
      entries: entered ? [{ player: me }] : [{ player: 'X' }],
      settled: { kind, winners: win ? [me] : ['X'] },
    })
    expect(correctStreak([r(1, true), r(2, true), r(3, true)], me)).toBe(3)
    expect(correctStreak([r(1, true), r(2, false), r(3, true)], me)).toBe(1)
    expect(correctStreak([r(1, true), r(2, true, 'refund'), r(3, true, 'paid', false)], me)).toBe(1)
    expect(correctStreak([{ end: 1, entries: [{ player: me }], settled: null }], me)).toBe(0)
  })
})
