import {
  buildInviteUrl,
  buildShareUrl,
  decodeInvite,
  encodeInvite,
  generateCircleId,
  parseInviteUrl,
  validateCircle,
} from '@/lib/circle/invite'
import { base64urlDecode, base64urlEncode, utf8Decode, utf8Encode } from '@/lib/base64url'
import { keys, makeCircle } from './fixtures'

describe('invite encode/decode', () => {
  it('round-trips a circle', () => {
    const c = makeCircle()
    expect(decodeInvite(encodeInvite(c))).toEqual(c)
  })

  it('round-trips unicode names', () => {
    const c = makeCircle({ name: 'Família 💰 Savings' })
    expect(decodeInvite(encodeInvite(c)).name).toBe('Família 💰 Savings')
  })

  it('builds and parses deep links', () => {
    const c = makeCircle()
    const url = buildInviteUrl(c)
    expect(url.startsWith('teza8://join?v=2&d=')).toBe(true)
    expect(url.split('&d=')[1]).not.toMatch(/[+/=]/)
    expect(parseInviteUrl(url)).toEqual(c)
    expect(parseInviteUrl(url.replace('teza8://', 'teza8:///'))).toEqual(c)
    // legacy orbit:// invites (the Worker's /join page and old QR codes) still parse
    expect(parseInviteUrl(url.replace('teza8://', 'orbit://'))).toEqual(c)
    expect(parseInviteUrl(url.replace('teza8://', 'orbit:///'))).toEqual(c)
    expect(parseInviteUrl(encodeInvite(c))).toEqual(c)
    expect(parseInviteUrl(buildShareUrl(c, 'https://orbit-proxy.someone.workers.dev/'))).toEqual(c)
    expect(buildShareUrl(c, 'https://orbit-proxy.someone.workers.dev/')).toMatch(
      /^https:\/\/orbit-proxy\.someone\.workers\.dev\/join\?v=2&d=/,
    )
  })

  it('rejects other links, versions and damaged data', () => {
    const c = makeCircle()
    expect(() => parseInviteUrl('https://evil.example/join?v=2&d=' + encodeInvite(c))).toThrow('Not a Teza8')
    expect(() => parseInviteUrl(`orbit://join?v=9&d=${encodeInvite(c)}`)).toThrow('Unsupported')
    expect(() => parseInviteUrl('orbit://join?v=2')).toThrow('no Circle data')
    expect(() => decodeInvite('!!!')).toThrow()
    expect(() => decodeInvite(encodeInvite(c).slice(0, 20))).toThrow()
  })

  it('validates circles', () => {
    expect(validateCircle(makeCircle())).toEqual([])
    expect(validateCircle(makeCircle({ members: [keys[0], keys[0]] })).join()).toMatch(/Duplicate/)
    expect(validateCircle(makeCircle({ members: [keys[0], 'bad'] })).join()).toMatch(/Invalid member/)
    expect(validateCircle(makeCircle({ amountUsd: 0 })).join()).toMatch(/Share/)
    expect(validateCircle(makeCircle({ amountUsd: 12.345 })).join()).toMatch(/whole cents/)
    expect(validateCircle(makeCircle({ amountUsd: 12.5 }))).toEqual([])
    expect(validateCircle(makeCircle({ startDate: '07/12/2026' })).join()).toMatch(/Start date/)
    expect(() => encodeInvite(makeCircle({ name: '' }))).toThrow()
  })

  it('stores the share in dollars with no mint in the invite', () => {
    const wire = JSON.parse(utf8Decode(base64urlDecode(encodeInvite(makeCircle({ amountUsd: 20 })))))
    expect(wire.u).toBe(20)
    expect(wire.m).toBeUndefined()
    expect(wire.a).toBeUndefined()
  })

  it('still reads v1 invites (USDC amount) as a dollar share', () => {
    const v1 = {
      i: 'abc123xyz0',
      n: 'Old Circle',
      a: 15,
      m: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
      d: 6,
      c: 'weekly',
      s: '2026-12-07',
      p: keys,
      w: 'devnet',
    }
    const code = base64urlEncode(utf8Encode(JSON.stringify(v1)))
    const c = parseInviteUrl(`orbit://join?v=1&d=${code}`)
    expect(c.amountUsd).toBe(15)
    expect(c.name).toBe('Old Circle')
    expect(c).not.toHaveProperty('mint')
    // Teza8 is mainnet-only: an old devnet invite opens as a mainnet Circle
    expect(c.network).toBe('mainnet')
  })

  it('generates ids in the memo-safe alphabet', () => {
    let i = 0
    const seq = () => (i++ % 36) / 36
    const id = generateCircleId(seq)
    expect(id).toMatch(/^[a-z0-9]{10}$/)
    expect(generateCircleId()).toMatch(/^[a-z0-9]{10}$/)
  })

  it('base64url helpers match Node', () => {
    const s = 'hello wörld ✓'
    const enc = base64urlEncode(utf8Encode(s))
    expect(enc).toBe(Buffer.from(s, 'utf8').toString('base64url'))
    expect(utf8Decode(base64urlDecode(enc))).toBe(s)
  })
})

describe('address validation', () => {
  const { isValidAddress, shortAddress } = require('@/lib/address')
  it('accepts real keys and rejects junk', () => {
    expect(isValidAddress(keys[0])).toBe(true)
    expect(isValidAddress('11111111111111111111111111111111')).toBe(true)
    expect(isValidAddress('0OIl' + keys[0].slice(4))).toBe(false)
    expect(isValidAddress('abc')).toBe(false)
    expect(shortAddress(keys[0])).toBe('AKnL…RSZ9')
  })
})
