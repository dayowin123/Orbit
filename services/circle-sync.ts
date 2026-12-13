import AsyncStorage from '@react-native-async-storage/async-storage'
import { appUrl } from '@/lib/deeplink'
import { Circle } from '@/lib/circle/types'
import {
  describeEvent,
  freshAddedEvents,
  hideMessage,
  joinMessage,
  mergeTombstones,
  MemberProfile,
  mergeSync,
  newHostToken,
  parseSynced,
  SyncedCircle,
} from '@/lib/circle/sync'
import { shortAddress } from '@/lib/address'
import {
  clearCircleDeleted,
  loadCircles,
  loadDeletedCircles,
  loadLabels,
  loadSettings,
  markCircleDeleted,
  saveCircles,
  saveDeletedCircles,
} from './storage'
import { notifyNow } from './notifications'

/** Only public data: host tokens (random, not wallet keys), member names/avatars, activity. */
const K = {
  tokens: 'orbit.hostTokens.v1',
  meta: 'orbit.circleMeta.v1',
  known: 'orbit.circleKnown.v1',
  announced: 'teza8.circleAnnounced.v1',
}

export interface CircleMeta {
  host: string
  version: number
  profiles: Record<string, MemberProfile>
  activity: SyncedCircle['activity']
  syncedAt: number
}

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
const writeJson = (key: string, v: unknown) => AsyncStorage.setItem(key, JSON.stringify(v))

export const loadCircleMeta = () => readJson<Record<string, CircleMeta>>(K.meta, {})
const loadTokens = () => readJson<Record<string, string>>(K.tokens, {})

export async function isHostOnThisPhone(circleId: string): Promise<boolean> {
  return !!(await loadTokens())[circleId]
}

function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n)
  crypto.getRandomValues(out)
  return out
}

async function base(): Promise<string> {
  return (await loadSettings()).proxyUrl.replace(/\/+$/, '')
}

async function call<T>(path: string, init?: { method: 'POST'; body: unknown }, timeoutMs = 12_000): Promise<T> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(`${await base()}${path}`, {
      method: init?.method ?? 'GET',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: init ? JSON.stringify(init.body) : undefined,
      signal: ctl.signal,
    })
    const body = await res.json().catch(() => ({}))
    // The deployed Worker still says "Orbit" in a few messages; show the app's name.
    if (!res.ok)
      throw new Error(String((body as any)?.error || `Circle sync error ${res.status}`).replace(/\bOrbit\b/g, 'Teza8'))
    return body as T
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw new Error('Circle sync timed out. Check your connection.')
    throw e
  } finally {
    clearTimeout(timer)
  }
}

async function saveMeta(s: SyncedCircle) {
  const meta = await loadCircleMeta()
  meta[s.circle.id] = {
    host: s.host,
    version: s.version,
    profiles: s.profiles,
    activity: s.activity,
    syncedAt: Date.now(),
  }
  await writeJson(K.meta, meta)
}

async function rememberMembers(c: Circle) {
  const known = await readJson<Record<string, string[]>>(K.known, {})
  known[c.id] = [...c.members]
  await writeJson(K.known, known)
}

async function saveLocal(c: Circle) {
  const all = await loadCircles()
  await saveCircles([...all.filter((x) => x.id !== c.id), c])
}

/**
 * Shares a Circle this phone hosts (new, or after the host adds or removes a member).
 * The first publish creates the host token; later ones must carry it.
 */
export async function publishCircle(
  circle: Circle,
  opts: { host: string; profile?: { name: string; avatar: number | null }; names?: Record<string, string> },
): Promise<SyncedCircle> {
  const tokens = await loadTokens()
  if (!tokens[circle.id]) {
    tokens[circle.id] = newHostToken(randomBytes)
    await writeJson(K.tokens, tokens)
  }
  const raw = await call<unknown>('/circles/publish', {
    method: 'POST',
    body: { circle, token: tokens[circle.id], host: opts.host, profile: opts.profile, names: opts.names },
  })
  const s = parseSynced(raw)
  if (!s) throw new Error('Circle sync sent back something unexpected')
  await saveMeta(s)
  await rememberMembers(s.circle)
  return s
}

export async function fetchCircle(id: string): Promise<SyncedCircle | null> {
  try {
    return parseSynced(await call<unknown>(`/circles/get?id=${encodeURIComponent(id)}`, undefined, 8_000))
  } catch {
    return null
  }
}

/**
 * Joins a Circle from its invite. `sign` asks the wallet to sign the join message (one approval,
 * no transaction, no fee), which proves this wallet is really joining.
 */
export async function joinCircle(
  id: string,
  address: string,
  profile: { name: string; avatar: number | null },
  sign: (message: string) => Promise<string>,
): Promise<SyncedCircle> {
  const ts = Math.floor(Date.now() / 1000)
  const sig = await sign(joinMessage(id, address, ts))
  // Joining on purpose (from an invite) brings back a Circle deleted on this phone.
  await clearCircleDeleted(id)
  const raw = await call<unknown>('/circles/join', {
    method: 'POST',
    body: { id, address, ts, sig, name: profile.name, avatar: profile.avatar },
  })
  const s = parseSynced(raw)
  if (!s) throw new Error('Circle sync sent back something unexpected')
  await saveLocal(s.circle)
  await saveMeta(s)
  await rememberMembers(s.circle)
  return s
}

/**
 * Deletes a Circle for good. A tombstone on this phone keeps every sync, list and notification
 * from bringing it back, and (when `opts` carries the wallet and a signer) the hub records it too,
 * keyed by wallet + Circle id, so clearing the app's data or reinstalling does not restore it.
 * Joining again from an invite clears both. Returns whether the hub recorded it.
 */
export async function deleteCircleOnPhone(
  id: string,
  opts?: { address: string | null; sign?: (message: string) => Promise<string> },
): Promise<boolean> {
  let recorded = false
  if (opts?.address && opts.sign) {
    try {
      const ts = Math.floor(Date.now() / 1000)
      const sig = await opts.sign(hideMessage(id, opts.address, ts))
      await call('/circles/hide', { method: 'POST', body: { id, address: opts.address, ts, sig } })
      recorded = true
    } catch {
      // Wallet closed or offline: still deleted on this phone (an older Worker has no /circles/hide).
    }
  }
  await markCircleDeleted(id)
  const all = await loadCircles()
  await saveCircles(all.filter((c) => c.id !== id))
  const known = await readJson<Record<string, string[]>>(K.known, {})
  delete known[id]
  await writeJson(K.known, known)
  const meta = await loadCircleMeta()
  delete meta[id]
  await writeJson(K.meta, meta)
  return recorded
}

/** The user opens a Circle from an invite while it is already theirs: undelete it and save it. */
export async function restoreCircleFromInvite(c: Circle) {
  await clearCircleDeleted(c.id)
  await saveLocal(c)
  await rememberMembers(c)
}

let running: Promise<number> | null = null

/**
 * Pulls every Circle this wallet is in, saves them, and notifies about Circles it was added to and
 * members who joined. Also shares Circles this phone hosts that the server hasn't seen yet.
 * Returns how many notifications were shown. Safe to call often; overlapping calls share one run.
 */
export function syncCircles(
  me: string | null,
  opts: { notify?: boolean; profile?: { name: string; avatar: number | null } } = {},
): Promise<number> {
  if (!me) return Promise.resolve(0)
  if (running) return running
  running = (async () => {
    const [local, tokens, meta] = await Promise.all([loadCircles(), loadTokens(), loadCircleMeta()])
    // Hosted Circles not shared yet (made offline, or by an older build): share them now.
    for (const c of local) {
      const iHost = !!tokens[c.id] || (!meta[c.id] && c.members[0] === me)
      if (iHost && !meta[c.id]) {
        await publishCircle(c, { host: me, profile: opts.profile }).catch(() => null)
      }
    }
    const res = await call<{ circles: unknown[]; hidden?: unknown }>(`/circles/mine?w=${encodeURIComponent(me)}`)
    // Circles this wallet deleted (on this phone before a reinstall, or another phone) stay deleted.
    const localGone = await loadDeletedCircles()
    const gone = mergeTombstones(localGone, res.hidden)
    if (gone.length !== localGone.length) await saveDeletedCircles(gone)
    const server = (res.circles ?? [])
      .map(parseSynced)
      .filter((x): x is SyncedCircle => !!x)
      .filter((x) => !gone.includes(x.circle.id))
    const known = await readJson<Record<string, string[]>>(K.known, {})
    const merged = mergeSync(await loadCircles(), known, server, me, gone)
    await saveCircles(merged.circles)
    await writeJson(K.known, merged.known)
    const allMeta = await loadCircleMeta()
    for (const s of server.filter((x) => !gone.includes(x.circle.id)))
      allMeta[s.circle.id] = {
        host: s.host,
        version: s.version,
        profiles: s.profiles,
        activity: s.activity,
        syncedAt: Date.now(),
      }
    await writeJson(K.meta, allMeta)
    const announced = await readJson<string[]>(K.announced, [])
    const events = freshAddedEvents(merged.events, announced, gone)
    const added = merged.events.filter((e) => e.kind === 'added').map((e) => (e as { circle: Circle }).circle.id)
    if (added.length) await writeJson(K.announced, [...new Set([...announced, ...added])].slice(-500))
    if (opts.notify === false) return 0
    const labels = await loadLabels()
    let shown = 0
    for (const e of events) {
      const circleId = e.kind === 'removed' ? e.circleId : e.circle.id
      const profiles = allMeta[circleId]?.profiles ?? {}
      const nameOf = (a: string) => labels[a] || profiles[a]?.name || shortAddress(a)
      const msg = describeEvent(e, nameOf)
      await notifyNow(msg.title, msg.body, appUrl(`circle/${circleId}`)).catch(() => {})
      shown++
    }
    return shown
  })().finally(() => {
    running = null
  })
  return running
}
