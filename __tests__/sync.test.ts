import { activityLine, describeEvent, joinMessage, mergeSync, parseSynced, SyncedCircle } from '@/lib/circle/sync'
import { base58Encode } from '@/lib/base58'
import { currentRound, potUsd } from '@/lib/circle/rounds'
import { validateCircle } from '@/lib/circle/invite'
import { keys, makeCircle } from './fixtures'

const [A, B, C] = keys
const synced = (members: string[], host = A): SyncedCircle => ({
  circle: makeCircle({ members }),
  host,
  version: 1,
  updatedAt: 1,
  profiles: { [C]: { name: 'Mr C', avatar: 3 } },
  activity: [],
})

describe('circle sync merge', () => {
  it('B finds a Circle A added them to, and is told who added them', () => {
    const r = mergeSync([], {}, [synced([A, B])], B)
    expect(r.circles).toHaveLength(1)
    expect(r.events).toEqual([{ kind: 'added', circle: makeCircle({ members: [A, B] }), by: A }])
    expect(describeEvent(r.events[0], (a) => (a === A ? 'Mr A' : a)).title).toBe('You were added to Family Circle')
  })

  it('A and B both hear that C joined, once', () => {
    for (const me of [A, B]) {
      const local = [makeCircle({ members: [A, B] })]
      const r1 = mergeSync(local, { [local[0].id]: [A, B] }, [synced([A, B, C])], me)
      expect(r1.events).toEqual([{ kind: 'joined', circle: makeCircle({ members: [A, B, C] }), who: C }])
      expect(r1.circles[0].members).toEqual([A, B, C])
      const r2 = mergeSync(r1.circles, r1.known, [synced([A, B, C])], me)
      expect(r2.events).toEqual([])
    }
  })

  it('the host is not told about their own new Circle; unpublished Circles are kept', () => {
    const r = mergeSync([makeCircle({ id: 'local0000', members: [A, B] })], {}, [synced([A])], A)
    expect(r.events).toEqual([])
    expect(r.circles.map((c) => c.id).sort()).toEqual(['abc123xyz0', 'local0000'])
  })

  it('a member the host removed loses the Circle', () => {
    const local = [makeCircle({ members: [A, B] })]
    const r = mergeSync(local, { [local[0].id]: [A, B] }, [], B)
    expect(r.circles).toEqual([])
    expect(r.events[0].kind).toBe('removed')
  })

  it('parses server records and drops junk', () => {
    expect(parseSynced({ nope: 1 })).toBeNull()
    const s = parseSynced({ ...synced([A, C]), profiles: { [C]: { name: 'Mr C', avatar: 99 } } })!
    expect(s.profiles[C]).toEqual({ name: 'Mr C', avatar: null })
  })

  it('activity lines read naturally', () => {
    const nameOf = (a: string) => ({ [A]: 'Mr A', [B]: 'Mr B', [C]: 'Mr C' })[a] ?? a
    expect(activityLine({ t: 1, kind: 'join', who: C }, nameOf)).toBe('Mr C joined with the invite')
    expect(activityLine({ t: 1, kind: 'add', who: B, by: A }, nameOf)).toBe('Mr A added Mr B')
  })

  it('join message matches the proxy format', () => {
    expect(joinMessage('abc123xyz0', A, 1700000000)).toBe(`Orbit: join Circle abc123xyz0 as ${A} at 1700000000`)
  })
})

describe('one-member Circles (waiting for people to scan the QR)', () => {
  it('are valid and do not crash the round maths', () => {
    const c = makeCircle({ members: [A] })
    expect(validateCircle(c)).toEqual([])
    expect(currentRound(c, new Date('2026-12-08')).recipient).toBe(A)
    expect(potUsd(c)).toBe(0)
  })
})

describe('base58', () => {
  it('encodes like Solana', () => {
    expect(base58Encode(new Uint8Array(32))).toBe('11111111111111111111111111111111')
    expect(base58Encode(new Uint8Array([0, 0, 1]))).toBe('112')
  })
})
