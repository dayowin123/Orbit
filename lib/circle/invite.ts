import { base64urlDecode, base64urlEncode, utf8Decode, utf8Encode } from '../base64url'
import { isValidAddress } from '../address'
import { Cadence, CADENCE_DAYS, Circle, CircleNetwork, circleNetwork, TEST_ID_SUFFIX } from './types'

/** v2: the share is in US dollars and members choose the token at pay time. v1 (USDC amount + mint) still decodes. */
export const INVITE_VERSION = 2
export const INVITE_SCHEME = 'orbit'
const MAX_MEMBERS = 20

/** Compact wire format (short keys keep the QR small). */
interface WireCircle {
  i: string
  n: string
  /** v2: share in US dollars */
  u?: number
  /** v1 only: share in whole USDC */
  a?: number
  c: Cadence
  s: string
  p: string[]
  /**
   * Cluster: 'mainnet' or 'devnet' (Test). Missing = mainnet (older invites). The Circle id carries
   * the same information (Test ids end in TEST_ID_SUFFIX), and the id wins: a 'devnet' invite from
   * the old devnet-only builds has a plain id and opens on Main, as it did in the mainnet-only build.
   */
  w?: string
}

/** 10 random characters; Test (devnet) Circles add TEST_ID_SUFFIX so their network survives sync. */
export function generateCircleId(random: () => number = Math.random, network: CircleNetwork = 'mainnet'): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
  let id = ''
  for (let i = 0; i < 10; i++) id += chars[Math.floor(random() * chars.length) % chars.length]
  return network === 'devnet' ? id + TEST_ID_SUFFIX : id
}

export function validateCircle(c: Circle): string[] {
  const errors: string[] = []
  if (!/^[a-z0-9]{6,16}$/.test(c.id)) errors.push('Circle id must be 6-16 lowercase letters or digits')
  if (!c.name || c.name.trim().length === 0) errors.push('Name is required')
  if (c.name && c.name.length > 40) errors.push('Name must be 40 characters or fewer')
  if (!(c.amountUsd >= 0.01) || c.amountUsd > 1_000_000 || !Number.isFinite(c.amountUsd))
    errors.push('Share must be between $0.01 and $1,000,000')
  else if (Math.abs(Math.round(c.amountUsd * 100) - c.amountUsd * 100) > 1e-6)
    errors.push('Share must be in whole cents (e.g. 20 or 12.50)')
  if (!(c.cadence in CADENCE_DAYS)) errors.push('Cadence must be weekly or biweekly')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.startDate) || Number.isNaN(Date.parse(c.startDate)))
    errors.push('Start date must be YYYY-MM-DD')
  if (!Array.isArray(c.members) || c.members.length < 1) errors.push('A Circle needs at least 1 member')
  if (c.members?.length > MAX_MEMBERS) errors.push(`A Circle can have at most ${MAX_MEMBERS} members`)
  const seen = new Set<string>()
  for (const m of c.members ?? []) {
    if (!isValidAddress(m)) errors.push(`Invalid member address: ${m}`)
    if (seen.has(m)) errors.push(`Duplicate member: ${m}`)
    seen.add(m)
  }
  if (c.network !== 'mainnet' && c.network !== 'devnet') errors.push('Unknown network')
  else if (c.network !== circleNetwork(c)) errors.push('Circle id does not match its network')
  return errors
}

export function encodeInvite(c: Circle): string {
  const errors = validateCircle(c)
  if (errors.length) throw new Error(errors.join('; '))
  const wire: WireCircle = {
    i: c.id,
    n: c.name.trim(),
    u: c.amountUsd,
    c: c.cadence,
    s: c.startDate,
    p: c.members,
    w: c.network,
  }
  return base64urlEncode(utf8Encode(JSON.stringify(wire)))
}

export function decodeInvite(data: string): Circle {
  let wire: WireCircle
  try {
    wire = JSON.parse(utf8Decode(base64urlDecode(data)))
  } catch {
    throw new Error('This invite code is damaged or incomplete')
  }
  const c: Circle = {
    id: String(wire.i ?? ''),
    name: String(wire.n ?? ''),
    // v1 invites carried a USDC amount; USDC is a dollar stablecoin, so it maps to the same dollar share.
    amountUsd: Number(wire.u ?? wire.a),
    cadence: wire.c,
    startDate: String(wire.s ?? ''),
    members: Array.isArray(wire.p) ? wire.p.map(String) : [],
    network: 'mainnet',
  }
  c.network = circleNetwork(c)
  const errors = validateCircle(c)
  if (errors.length) throw new Error(`Invalid invite: ${errors.join('; ')}`)
  return c
}

export function buildInviteUrl(c: Circle): string {
  return `${INVITE_SCHEME}://join?v=${INVITE_VERSION}&d=${encodeInvite(c)}`
}

/**
 * Clickable https invite for chat apps (they never linkify orbit://). The Worker's /join page opens
 * the orbit:// link in the app, or offers the APK when Orbit is not installed.
 */
export function buildShareUrl(c: Circle, base: string): string {
  return `${base.replace(/\/+$/, '')}/join?v=${INVITE_VERSION}&d=${encodeInvite(c)}`
}

/** Accepts orbit://join?v=1&d=..., orbit:///join?..., https://<host>/join?..., or a raw code. */
export function parseInviteUrl(input: string): Circle {
  const text = input.trim()
  const q = text.indexOf('?')
  if (q === -1) return decodeInvite(text)
  const head = text.slice(0, q).toLowerCase()
  if (!/^orbit:\/{2,3}join\/?$/.test(head) && !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\/join\/?$/.test(head))
    throw new Error('Not an Orbit invite link')
  const params: Record<string, string> = {}
  for (const part of text.slice(q + 1).split('&')) {
    const [k, v = ''] = part.split('=')
    params[decodeURIComponent(k)] = decodeURIComponent(v)
  }
  if (params.v && Number(params.v) !== INVITE_VERSION && Number(params.v) !== 1)
    throw new Error(`Unsupported invite version ${params.v}`)
  if (!params.d) throw new Error('Invite link has no Circle data')
  return decodeInvite(params.d)
}
