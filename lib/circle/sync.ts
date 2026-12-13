/**
 * Circle sync (pure, unit-tested). The Teza8 proxy keeps one shared copy of each Circle so that:
 *  - a wallet the host adds finds the Circle on its own phone ("You were added to Family"),
 *  - someone who scans the invite and joins shows up for the host and every other member,
 *  - members see each other's names and avatars instead of bare addresses.
 * Payments stay on chain; this only shares who is in the Circle.
 */
import { cadenceWords, Circle, isCadence, isRetiredTestCircleId, TermSegment } from './types'
import { termsDiffer } from './edit'
import { formatUsdCents } from '../pricing'

export interface MemberProfile {
  name: string
  avatar: number | null
}

export type ActivityKind = 'create' | 'add' | 'join' | 'remove' | 'edit'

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
  | { kind: 'updated'; circle: Circle; by: string }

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
    isCadence(x.cadence) &&
    typeof x.startDate === 'string' &&
    Array.isArray(x.members) &&
    x.members.length > 0 &&
    x.members.every((m) => typeof m === 'string')
  )
}

/** Keeps a well-formed schedule (host edits for future rounds), else drops it. */
export function cleanSchedule(raw: unknown): TermSegment[] | undefined {
  if (!Array.isArray(raw) || !raw.length || raw.length > 20) return undefined
  const out: TermSegment[] = []
  for (const s of raw as any[]) {
    if (!s || !Number.isInteger(s.from) || s.from < 1) return undefined
    if (typeof s.amountUsd !== 'number' || !(s.amountUsd > 0)) return undefined
    if (!isCadence(s.cadence)) return undefined
    if (typeof s.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s.date)) return undefined
    if (out.length && s.from <= out[out.length - 1].from) return undefined
    out.push({ from: s.from, amountUsd: s.amountUsd, cadence: s.cadence, date: s.date })
  }
  return out[0].from === 1 ? out : undefined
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
        .filter((e) => e && typeof e.who === 'string' && ['create', 'add', 'join', 'remove', 'edit'].includes(e.kind))
        .map((e) => ({
          t: Number(e.t) || 0,
          kind: e.kind as ActivityKind,
          who: e.who,
          by: typeof e.by === 'string' ? e.by : undefined,
        }))
    : []
  const schedule = cleanSchedule((r.circle as Circle).schedule)
  const circle: Circle = { ...(r.circle as Circle), network: 'mainnet' }
  if (schedule) circle.schedule = schedule
  else delete circle.schedule
  return {
    circle,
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
      // The host changed the name, share or schedule: tell everyone else once.
      const old = byId.get(c.id)
      if (old && s.host !== me && termsDiffer(old, c)) events.push({ kind: 'updated', circle: c, by: s.host })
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
      body: `${nameOf(e.by)} added you to a ${formatUsdCents(e.circle.amountUsd)} ${cadenceWords(e.circle.cadence)} Circle. Tap to see your turn.`,
    }
  if (e.kind === 'joined')
    return {
      title: `${nameOf(e.who)} joined ${e.circle.name}`,
      body: `${e.circle.name} now has ${e.circle.members.length} members.`,
    }
  if (e.kind === 'updated')
    return {
      title: `${e.circle.name} was updated by the host`,
      body: `${nameOf(e.by)} changed the Circle. Open it to see the new terms.`,
    }
  return { title: `Removed from ${e.circleName}`, body: 'The host removed you from this Circle.' }
}

/** One line for the Circle's activity list. */
export function activityLine(a: CircleActivity, nameOf: (a: string) => string): string {
  if (a.kind === 'create') return `${nameOf(a.who)} created the Circle`
  if (a.kind === 'join') return `${nameOf(a.who)} joined with the invite`
  if (a.kind === 'add') return `${a.by ? nameOf(a.by) : 'The host'} added ${nameOf(a.who)}`
  if (a.kind === 'edit') return `${nameOf(a.who)} updated the Circle`
  return `${a.by ? nameOf(a.by) : 'The host'} removed ${nameOf(a.who)}`
}

/** Random host token (hex). The proxy keeps only its hash; it lets this phone update the Circle. */
export function newHostToken(randomBytes: (n: number) => Uint8Array): string {
  return [...randomBytes(24)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Message an older build had the wallet sign to delete (hide) a Circle. Kept so the text stays in
 * step with the proxy's hideMessage, which still checks a signature when one is sent.
 */
export function hideMessage(id: string, address: string, ts: number): string {
  return `Teza8: delete Circle ${id} for ${address} at ${ts}`
}

/** Body for POST /circles/hide. No signature: deleting never opens the wallet. */
export function hideRequest(
  id: string,
  address: string,
  nowMs = Date.now(),
): { id: string; address: string; ts: number } {
  return { id, address, ts: Math.floor(nowMs / 1000) }
}

/** Adds the server's tombstones (Circles this wallet deleted on any phone) to the local list. */
export function mergeTombstones(local: readonly string[], server: unknown, max = 500): string[] {
  if (!Array.isArray(server)) return [...local]
  let out = [...local]
  for (const id of server)
    if (typeof id === 'string' && /^[a-z0-9]{6,16}$/.test(id) && !out.includes(id)) out = addTombstone(out, id, max)
  return out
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
