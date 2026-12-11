/**
 * Circle sync (pure, unit-tested). The Teza8 proxy keeps one shared copy of each Circle so that:
 *  - a wallet the host adds finds the Circle on its own phone ("You were added to Family"),
 *  - someone who scans the invite and joins shows up for the host and every other member,
 *  - members see each other's names and avatars instead of bare addresses.
 * Payments stay on chain; this only shares who is in the Circle.
 */
import { Circle, isRetiredTestCircleId } from './types'

export interface MemberProfile {
  name: string
  avatar: number | null
}

export type ActivityKind = 'create' | 'add' | 'join' | 'remove'

export interface CircleActivity {
  /** ms since epoch */
  t: number
  kind: ActivityKind
  who: string
  by?: string
}

export interface SyncedCircle {
  circle: Circle
  host: string
  version: number
  updatedAt: number
  profiles: Record<string, MemberProfile>
  activity: CircleActivity[]
}

export type SyncEvent =
  | { kind: 'added'; circle: Circle; by: string }
  | { kind: 'joined'; circle: Circle; who: string }
  | { kind: 'removed'; circleId: string; circleName: string }

/** Message the joining wallet signs. Must match proxy/src/circles.mjs joinMessage. */
export function joinMessage(id: string, address: string, ts: number): string {
  // Keep the "Orbit:" wording after the Teza8 rename: the deployed Worker verifies this exact signed text.
  return `Orbit: join Circle ${id} as ${address} at ${ts}`
}

function isCircle(c: unknown): c is Circle {
  const x = c as Circle
  return (
    !!x &&
    typeof x.id === 'string' &&
    typeof x.name === 'string' &&
    typeof x.amountUsd === 'number' &&
    (x.cadence === 'weekly' || x.cadence === 'biweekly') &&
    typeof x.startDate === 'string' &&
    Array.isArray(x.members) &&
    x.members.length > 0 &&
    x.members.every((m) => typeof m === 'string')
  )
}

/** Validates one record from the proxy. Returns null for anything malformed. */
export function parseSynced(raw: unknown): SyncedCircle | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!isCircle(r.circle)) return null
  // Test network Circles from the retired devnet build are not shown on mainnet.
  if (isRetiredTestCircleId((r.circle as Circle).id)) return null
  const profiles: Record<string, MemberProfile> = {}
  for (const [a, p] of Object.entries((r.profiles as Record<string, any>) ?? {})) {
    if (!p || typeof p !== 'object') continue
    profiles[a] = {
      name: typeof p.name === 'string' ? p.name.slice(0, 24) : '',
      avatar: Number.isInteger(p.avatar) && p.avatar >= 0 && p.avatar < 30 ? p.avatar : null,
    }
  }
  const activity = Array.isArray(r.activity)
    ? (r.activity as any[])
        .filter((e) => e && typeof e.who === 'string' && ['create', 'add', 'join', 'remove'].includes(e.kind))
        .map((e) => ({
          t: Number(e.t) || 0,
          kind: e.kind as ActivityKind,
          who: e.who,
          by: typeof e.by === 'string' ? e.by : undefined,
        }))
    : []
  return {
    circle: { ...(r.circle as Circle), network: 'mainnet' },
    host: typeof r.host === 'string' ? r.host : (r.circle as Circle).members[0],
    version: Number(r.version) || 0,
    updatedAt: Number(r.updatedAt) || 0,
    profiles,
    activity,
  }
}

/**
 * Merges the server's Circles into the phone's list and works out what to tell the user.
 * `known` maps circle id -> the member list this phone last saw (so each join is announced once).
 * Circles on the phone that the server doesn't know (old builds, not published yet) are kept.
 */
export function mergeSync(
  local: Circle[],
  known: Record<string, string[]>,
  server: SyncedCircle[],
  me: string,
  deleted: readonly string[] = [],
): { circles: Circle[]; known: Record<string, string[]>; events: SyncEvent[] } {
  const gone = new Set(deleted)
  const byId = new Map(local.filter((c) => !gone.has(c.id)).map((c) => [c.id, c]))
  const nextKnown: Record<string, string[]> = { ...known }
  for (const id of gone) delete nextKnown[id]
  const events: SyncEvent[] = []
  const serverIds = new Set<string>()
  for (const s of server) {
    const c = s.circle
    serverIds.add(c.id)
    // Deleted on this phone: the hub still lists it (there is no leave call), so never bring it back.
    if (gone.has(c.id)) continue
    const before = known[c.id] ?? byId.get(c.id)?.members ?? null
    if (!before) {
      // A Circle we have never seen that includes this wallet: someone else added us.
      if (s.host !== me) events.push({ kind: 'added', circle: c, by: s.host })
    } else {
      for (const m of c.members) if (!before.includes(m) && m !== me) events.push({ kind: 'joined', circle: c, who: m })
    }
    byId.set(c.id, c)
    nextKnown[c.id] = [...c.members]
  }
  // Circles the server says we are no longer in (the host removed us).
  for (const c of local) {
    if (serverIds.has(c.id) || gone.has(c.id)) continue
    if (known[c.id] && known[c.id].includes(me)) {
      events.push({ kind: 'removed', circleId: c.id, circleName: c.name })
      byId.delete(c.id)
      delete nextKnown[c.id]
    }
  }
  return { circles: [...byId.values()], known: nextKnown, events }
}

/** Plain-words notification for an event. `nameOf` turns an address into a display name. */
export function describeEvent(e: SyncEvent, nameOf: (a: string) => string): { title: string; body: string } {
  if (e.kind === 'added')
    return {
      title: `You were added to ${e.circle.name}`,
      body: `${nameOf(e.by)} added you to a $${e.circle.amountUsd} ${e.circle.cadence === 'weekly' ? 'weekly' : 'every 2 weeks'} Circle. Tap to see your turn.`,
    }
  if (e.kind === 'joined')
    return {
      title: `${nameOf(e.who)} joined ${e.circle.name}`,
      body: `${e.circle.name} now has ${e.circle.members.length} members.`,
    }
  return { title: `Removed from ${e.circleName}`, body: 'The host removed you from this Circle.' }
}

/** One line for the Circle's activity list. */
export function activityLine(a: CircleActivity, nameOf: (a: string) => string): string {
  if (a.kind === 'create') return `${nameOf(a.who)} created the Circle`
  if (a.kind === 'join') return `${nameOf(a.who)} joined with the invite`
  if (a.kind === 'add') return `${a.by ? nameOf(a.by) : 'The host'} added ${nameOf(a.who)}`
  return `${a.by ? nameOf(a.by) : 'The host'} removed ${nameOf(a.who)}`
}

/** Random host token (hex). The proxy keeps only its hash; it lets this phone update the Circle. */
export function newHostToken(randomBytes: (n: number) => Uint8Array): string {
  return [...randomBytes(24)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Circles deleted on this phone ("tombstones"). A deleted Circle stays hidden everywhere (lists,
 * sync, notifications) until the user joins it again on purpose from an invite.
 */
export function addTombstone(list: readonly string[], id: string, max = 500): string[] {
  return [...list.filter((x) => x !== id), id].slice(-max)
}
export function removeTombstone(list: readonly string[], id: string): string[] {
  return list.filter((x) => x !== id)
}
export function withoutDeleted<T extends { id: string }>(circles: T[], deleted: readonly string[]): T[] {
  if (!deleted.length) return circles
  const gone = new Set(deleted)
  return circles.filter((c) => !gone.has(c.id))
}

/**
 * "You were added" alerts fire once per Circle: ids already announced (or deleted) are dropped,
 * so a reinstall of the sync state or a repeat sync never repeats the alert.
 */
export function freshAddedEvents(
  events: SyncEvent[],
  announced: readonly string[],
  deleted: readonly string[] = [],
): SyncEvent[] {
  const skip = new Set([...announced, ...deleted])
  return events.filter((e) => e.kind !== 'added' || !skip.has(e.circle.id))
}
