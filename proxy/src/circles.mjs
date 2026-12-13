/**
 * Circle sync: a tiny shared registry so every member sees the same Circle.
 *
 *   POST /circles/publish  { circle, token, profile?: {name, avatar}, names?: {addr: name} }
 *        The host publishes (or updates) a Circle. `token` is a random secret only the host's
 *        phone holds; the hub stores its SHA-256. The first publish of an id claims it, and every
 *        later publish (host edits: name, share, schedule for future rounds, removing a member)
 *        must carry the same token, so members can never edit a Circle.
 *   POST /circles/join     { id, address, name?, avatar?, ts, sig }
 *        Someone who scanned the invite joins. `sig` is their wallet's Ed25519 signature
 *        (base58) of joinMessage(id, address, ts), so nobody can add a wallet they don't hold.
 *   GET  /circles/get?id=<id>      the Circle, its members' public names and its activity
 *   GET  /circles/mine?w=<wallet>  every Circle that wallet is a member of (minus the ones it hid),
 *        plus `hidden`: the ids it hid, so a phone that lost its data keeps them deleted
 *   POST /circles/hide     { id, address, ts, sig? }
 *        The user deleted (or left) a Circle on their phone. A tombstone keyed by wallet + Circle id
 *        keeps it out of /circles/mine, so clearing the app's data or reinstalling does not bring it
 *        back. Joining again from an invite clears it. No wallet signature is needed (deleting must
 *        not open a wallet): a tombstone only hides that Circle from that wallet's own restore, and
 *        the wallet must be a member of a Circle the hub knows. Unsigned hides are rate limited per
 *        wallet. An older app may still send `sig`; when present it must match.
 *
 * Only public data is stored: Circle terms, wallet addresses, display names, avatar numbers.
 * Storage is a Durable Object (SQLite, free plan) in production and a Map in tests.
 */
import { b58decode } from './predict.mjs'

export const MAX_MEMBERS = 20
export const MAX_CIRCLES_PER_WALLET = 50
const MAX_ACTIVITY = 30
const JOIN_WINDOW_S = 15 * 60
const ID_RE = /^[a-z0-9]{6,16}$/
const ADDR_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * How often members pay: 'weekly', 'biweekly', or 'd' + a custom number of days from 1 to 365
 * ('d3', 'd30'). Same rule as the app's lib/circle/types.ts cadenceDays.
 */
export function cadenceDays(c) {
  if (c === 'weekly') return 7
  if (c === 'biweekly') return 14
  const m = typeof c === 'string' ? /^d([1-9]\d{0,2})$/.exec(c) : null
  const n = m ? Number(m[1]) : 0
  return n >= 1 && n <= 365 ? n : null
}
export const isCadence = (c) => cadenceDays(c) !== null

export function joinMessage(id, address, ts) {
  return `Orbit: join Circle ${id} as ${address} at ${ts}`
}

/** Text the wallet signs to hide (delete) a Circle for itself. The app signs the same string. */
export function hideMessage(id, address, ts) {
  return `Teza8: delete Circle ${id} for ${address} at ${ts}`
}

const MAX_HIDDEN = 200
export const HIDE_LIMIT = 20
const HIDE_WINDOW_MS = 60 * 60 * 1000
async function hiddenOf(store, addr) {
  const v = await store.get(`h:${addr}`)
  return Array.isArray(v) ? v : []
}

export function isAddress(a) {
  if (typeof a !== 'string' || !ADDR_RE.test(a)) return false
  try {
    return b58decode(a).length === 32
  } catch {
    return false
  }
}

export function cleanName(n) {
  if (typeof n !== 'string') return ''
  return n
    .replace(/[\u0000-\u001f<>]/g, '')
    .trim()
    .slice(0, 24)
}

function cleanAvatar(a) {
  return Number.isInteger(a) && a >= 0 && a < 30 ? a : null
}

/** Same rules as the app's validateCircle, except one member is enough (the rest join by QR). */
export function validateCircle(c) {
  if (!c || typeof c !== 'object') return 'circle is required'
  if (!ID_RE.test(String(c.id ?? ''))) return 'bad circle id'
  const name = String(c.name ?? '').trim()
  if (!name || name.length > 40) return 'bad name'
  const amt = Number(c.amountUsd)
  if (!Number.isFinite(amt) || amt < 0.01 || amt > 1_000_000) return 'bad share'
  if (!isCadence(c.cadence)) return 'bad cadence'
  if (!DATE_RE.test(String(c.startDate ?? '')) || Number.isNaN(Date.parse(c.startDate))) return 'bad start date'
  if (!Array.isArray(c.members) || c.members.length < 1 || c.members.length > MAX_MEMBERS) return 'bad members'
  if (new Set(c.members).size !== c.members.length) return 'duplicate member'
  if (!c.members.every(isAddress)) return 'bad member address'
  if (c.schedule !== undefined && c.schedule !== null && !validSchedule(c.schedule)) return 'bad schedule'
  return null
}

/** Host edits for future rounds: segments { from, amountUsd, cadence, date }, from 1, increasing. */
export function validSchedule(s) {
  if (!Array.isArray(s) || s.length < 1 || s.length > MAX_MEMBERS) return false
  let last = 0
  for (const g of s) {
    if (!g || typeof g !== 'object') return false
    if (!Number.isInteger(g.from) || g.from <= last || g.from > MAX_MEMBERS) return false
    const amt = Number(g.amountUsd)
    if (!Number.isFinite(amt) || amt < 0.01 || amt > 1_000_000) return false
    if (!isCadence(g.cadence)) return false
    if (!DATE_RE.test(String(g.date ?? '')) || Number.isNaN(Date.parse(g.date))) return false
    last = g.from
  }
  return s[0].from === 1
}

/** True when the terms members see changed (name, share, cadence, dates). */
export function termsChanged(a, b) {
  if (!a || !b) return false
  return (
    a.name !== b.name ||
    a.amountUsd !== b.amountUsd ||
    a.cadence !== b.cadence ||
    a.startDate !== b.startDate ||
    JSON.stringify(a.schedule ?? null) !== JSON.stringify(b.schedule ?? null)
  )
}

function pickCircle(c) {
  const out = {
    id: c.id,
    name: String(c.name).trim(),
    amountUsd: Number(c.amountUsd),
    cadence: c.cadence,
    startDate: c.startDate,
    members: [...c.members],
    network: 'mainnet',
  }
  if (Array.isArray(c.schedule))
    out.schedule = c.schedule.map((g) => ({
      from: g.from,
      amountUsd: Number(g.amountUsd),
      cadence: g.cadence,
      date: g.date,
    }))
  return out
}

async function sha256Hex(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function verifyWalletSig(address, message, sigB58) {
  try {
    const pub = b58decode(address)
    const sig = b58decode(sigB58)
    if (pub.length !== 32 || sig.length !== 64) return false
    const key = await crypto.subtle.importKey('raw', pub, { name: 'Ed25519' }, false, ['verify'])
    return await crypto.subtle.verify('Ed25519', key, sig, new TextEncoder().encode(message))
  } catch {
    return false
  }
}

/** In-memory store with the same async get/put shape as Durable Object storage. */
export function memoryStore() {
  const m = new Map()
  return {
    get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined),
    put: async (k, v) => void m.set(k, structuredClone(v)),
  }
}

async function indexAdd(store, addr, id) {
  const key = `m:${addr}`
  const list = (await store.get(key)) ?? []
  if (list.includes(id)) return
  await store.put(key, [...list, id].slice(-MAX_CIRCLES_PER_WALLET))
}
async function indexRemove(store, addr, id) {
  const key = `m:${addr}`
  const list = (await store.get(key)) ?? []
  if (list.includes(id))
    await store.put(
      key,
      list.filter((x) => x !== id),
    )
}

async function setProfile(store, addr, name, avatar) {
  const n = cleanName(name)
  const a = cleanAvatar(avatar)
  if (!n && a === null) return
  const prev = (await store.get(`p:${addr}`)) ?? {}
  await store.put(`p:${addr}`, { name: n || prev.name || '', avatar: a ?? prev.avatar ?? null })
}

/** Public view of a stored record: no token hash. */
async function view(store, rec) {
  const profiles = {}
  for (const a of rec.circle.members) {
    const p = await store.get(`p:${a}`)
    const hostName = rec.names?.[a]
    if (p || hostName) profiles[a] = { name: p?.name || hostName || '', avatar: p?.avatar ?? null }
  }
  return {
    circle: rec.circle,
    host: rec.host,
    version: rec.version,
    updatedAt: rec.updatedAt,
    profiles,
    activity: rec.activity.slice(-MAX_ACTIVITY),
  }
}

export async function publish(store, body, nowMs = Date.now()) {
  const err = validateCircle(body?.circle)
  if (err) return { status: 400, body: { error: err } }
  const token = String(body?.token ?? '')
  if (token.length < 16 || token.length > 128) return { status: 400, body: { error: 'bad token' } }
  const circle = pickCircle(body.circle)
  const hash = await sha256Hex(token)
  const key = `c:${circle.id}`
  const prev = await store.get(key)
  if (prev && prev.tokenHash !== hash) return { status: 403, body: { error: 'This Circle belongs to another host' } }
  const host = prev?.host ?? (isAddress(body.host) ? body.host : circle.members[0])
  if (!circle.members.includes(host)) return { status: 400, body: { error: 'The host must stay a member' } }
  const names = {}
  for (const [a, n] of Object.entries(body.names ?? {}))
    if (circle.members.includes(a) && cleanName(n)) names[a] = cleanName(n)
  const activity = prev?.activity ?? [{ t: nowMs, kind: 'create', who: host }]
  const before = new Set(prev?.circle.members ?? [host])
  for (const a of circle.members) if (!before.has(a)) activity.push({ t: nowMs, kind: 'add', who: a, by: host })
  for (const a of before) if (!circle.members.includes(a)) activity.push({ t: nowMs, kind: 'remove', who: a, by: host })
  // Only the host token reaches this line, so an edit is always the host's.
  if (prev && termsChanged(prev.circle, circle)) activity.push({ t: nowMs, kind: 'edit', who: host, by: host })
  const rec = {
    circle,
    host,
    tokenHash: hash,
    names: { ...(prev?.names ?? {}), ...names },
    version: (prev?.version ?? 0) + 1,
    updatedAt: nowMs,
    activity: activity.slice(-MAX_ACTIVITY),
  }
  await store.put(key, rec)
  for (const a of circle.members) await indexAdd(store, a, circle.id)
  for (const a of before) if (!circle.members.includes(a)) await indexRemove(store, a, circle.id)
  if (body.profile) await setProfile(store, host, body.profile.name, body.profile.avatar)
  return { status: 200, body: await view(store, rec) }
}

export async function join(store, body, nowMs = Date.now()) {
  const id = String(body?.id ?? '')
  const address = String(body?.address ?? '')
  const ts = Number(body?.ts)
  if (!ID_RE.test(id)) return { status: 400, body: { error: 'bad circle id' } }
  if (!isAddress(address)) return { status: 400, body: { error: 'bad address' } }
  if (!Number.isInteger(ts) || Math.abs(nowMs / 1000 - ts) > JOIN_WINDOW_S)
    return { status: 400, body: { error: 'Join request expired. Try again.' } }
  if (!(await verifyWalletSig(address, joinMessage(id, address, ts), String(body?.sig ?? ''))))
    return { status: 401, body: { error: 'Wallet signature did not match' } }
  const key = `c:${id}`
  const rec = await store.get(key)
  if (!rec) return { status: 404, body: { error: 'The host has not shared this Circle yet. Ask them to open Teza8.' } }
  if (!rec.circle.members.includes(address)) {
    if (rec.circle.members.length >= MAX_MEMBERS) return { status: 409, body: { error: 'This Circle is full' } }
    rec.circle.members.push(address)
    rec.activity.push({ t: nowMs, kind: 'join', who: address })
    rec.activity = rec.activity.slice(-MAX_ACTIVITY)
    rec.version += 1
    rec.updatedAt = nowMs
    await store.put(key, rec)
  }
  await indexAdd(store, address, id)
  // Joining on purpose brings back a Circle this wallet deleted before.
  const hidden = await hiddenOf(store, address)
  if (hidden.includes(id))
    await store.put(
      `h:${address}`,
      hidden.filter((x) => x !== id),
    )
  await setProfile(store, address, body.name, body.avatar)
  return { status: 200, body: await view(store, rec) }
}

/** The wallet deleted or left a Circle: remember it server side so no restore brings it back. */
export async function hide(store, body, nowMs = Date.now()) {
  const id = String(body?.id ?? '')
  const address = String(body?.address ?? '')
  const ts = Number(body?.ts)
  if (!ID_RE.test(id)) return { status: 400, body: { error: 'bad circle id' } }
  if (!isAddress(address)) return { status: 400, body: { error: 'bad address' } }
  if (!Number.isInteger(ts) || Math.abs(nowMs / 1000 - ts) > JOIN_WINDOW_S)
    return { status: 400, body: { error: 'Request expired. Try again.' } }
  const sig = body?.sig
  if (sig !== undefined && sig !== null && sig !== '') {
    if (!(await verifyWalletSig(address, hideMessage(id, address, ts), String(sig))))
      return { status: 401, body: { error: 'Wallet signature did not match' } }
  } else {
    // Unsigned: only a member of a Circle the hub knows, a few times an hour.
    const rec = await store.get(`c:${id}`)
    const index = (await store.get(`m:${address}`)) ?? []
    if (!rec || !(rec.circle.members.includes(address) || index.includes(id)))
      return { status: 404, body: { error: 'Circle not found for this wallet' } }
    const rk = `hr:${address}`
    const recent = ((await store.get(rk)) ?? []).filter((t) => typeof t === 'number' && nowMs - t < HIDE_WINDOW_MS)
    if (recent.length >= HIDE_LIMIT) return { status: 429, body: { error: 'Too many deletes. Try again later.' } }
    await store.put(rk, [...recent, nowMs])
  }
  const hidden = await hiddenOf(store, address)
  if (!hidden.includes(id)) await store.put(`h:${address}`, [...hidden, id].slice(-MAX_HIDDEN))
  return { status: 200, body: { ok: true, hidden: [...new Set([...hidden, id])].slice(-MAX_HIDDEN) } }
}

export async function getOne(store, id) {
  if (!ID_RE.test(String(id ?? ''))) return { status: 400, body: { error: 'bad circle id' } }
  const rec = await store.get(`c:${id}`)
  if (!rec) return { status: 404, body: { error: 'Circle not found' } }
  return { status: 200, body: await view(store, rec) }
}

export async function mine(store, wallet) {
  if (!isAddress(wallet)) return { status: 400, body: { error: 'bad wallet' } }
  const ids = (await store.get(`m:${wallet}`)) ?? []
  const hidden = await hiddenOf(store, wallet)
  const out = []
  for (const id of ids) {
    if (hidden.includes(id)) continue
    const rec = await store.get(`c:${id}`)
    if (rec && rec.circle.members.includes(wallet)) out.push(await view(store, rec))
  }
  return { status: 200, body: { circles: out, hidden } }
}

/** Routes one request against a store. Used by the Durable Object and by tests / the Node server. */
export async function handleCircles(request, store, nowMs = Date.now()) {
  const url = new URL(request.url)
  let r
  try {
    if (request.method === 'POST') {
      const text = await request.text()
      if (text.length > 16_000) return { status: 413, body: { error: 'too large' } }
      let body
      try {
        body = JSON.parse(text)
      } catch {
        return { status: 400, body: { error: 'bad json' } }
      }
      if (url.pathname === '/circles/publish') r = await publish(store, body, nowMs)
      else if (url.pathname === '/circles/join') r = await join(store, body, nowMs)
      else if (url.pathname === '/circles/hide') r = await hide(store, body, nowMs)
    } else if (request.method === 'GET') {
      if (url.pathname === '/circles/get') r = await getOne(store, url.searchParams.get('id'))
      else if (url.pathname === '/circles/mine') r = await mine(store, url.searchParams.get('w'))
    }
  } catch {
    return { status: 500, body: { error: 'Circle sync failed' } }
  }
  return r ?? { status: 404, body: { error: 'Not found' } }
}

/** Durable Object: one instance ("hub") holds every Circle, so updates are never lost or raced. */
export class CircleHub {
  constructor(ctx) {
    this.ctx = ctx
  }
  async fetch(request) {
    const r = await handleCircles(request, this.ctx.storage)
    return new Response(JSON.stringify(r.body), {
      status: r.status,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    })
  }
}
