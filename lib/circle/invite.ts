import { base64urlDecode, base64urlEncode, utf8Decode, utf8Encode } from '../base64url'
import { isValidAddress } from '../address'
import { APP_SCHEME } from '../deeplink'
import { Cadence, Circle, isCadence, isRetiredTestCircleId } from './types'

/** v2: the share is in US dollars and members choose the token at pay time. v1 (USDC amount + mint) still decodes. */
export const INVITE_VERSION = 2
/** New invites use teza8://; legacy orbit:// invites (and the Worker's /join page) still open. */
export const INVITE_SCHEME = APP_SCHEME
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
  /** Cluster. Older invites may say 'devnet'; Teza8 is mainnet-only now, so every invite opens on mainnet. */
  w?: string
}

export function generateCircleId(random: () => number = Math.random): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
  let id = ''
  for (let i = 0; i < 10; i++) id += chars[Math.floor(random() * chars.length) % chars.length]
  return id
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
  if (!isCadence(c.cadence)) errors.push('How often must be weekly, every 2 weeks, or every 1 to 365 days')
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
  if (c.network !== 'mainnet') errors.push('Circles run on Solana mainnet')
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
  if (isRetiredTestCircleId(c.id))
    throw new Error('This invite is for a Test network Circle. Teza8 runs on Solana mainnet only now.')
  const errors = validateCircle(c)
  if (errors.length) throw new Error(`Invalid invite: ${errors.join('; ')}`)
  return c
}

export function buildInviteUrl(c: Circle): string {
  return `${INVITE_SCHEME}://join?v=${INVITE_VERSION}&d=${encodeInvite(c)}`
}

/**
 * Clickable https invite for chat apps (they never linkify custom schemes). The Worker's /join page
 * opens the legacy orbit:// link, which Teza8 still registers, or offers the APK.
 */
export function buildShareUrl(c: Circle, base: string): string {
  return `${base.replace(/\/+$/, '')}/join?v=${INVITE_VERSION}&d=${encodeInvite(c)}`
}

/** Accepts teza8://join?v=2&d=..., legacy orbit://join?v=1&d=..., orbit:///join?..., https://<host>/join?..., or a raw code. */
export function parseInviteUrl(input: string): Circle {
  const text = input.trim()
  const q = text.indexOf('?')
  if (q === -1) return decodeInvite(text)
  const head = text.slice(0, q).toLowerCase()
  if (
    !/^(?:teza8|orbit):\/{2,3}join\/?$/.test(head) &&
    !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\/join\/?$/.test(head)
  )
    throw new Error('Not a Teza8 invite link')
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

/**
 * Invite links for the Circle screen, or null when this Circle can't be shared by invite (for
 * example a Circle saved by an older build with no dollar share set): never throws, so the screen
 * still opens.
 */
export function safeInviteLinks(c: Circle, base: string): { invite: string; share: string } | null {
  try {
    return { invite: buildInviteUrl(c), share: buildShareUrl(c, base) }
  } catch {
    return null
  }
}
