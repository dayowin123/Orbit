import { greeting, greetingTokens } from '@/lib/greeting'
import { avatarPose, loopPhase, markPose, wrap01 } from '@/lib/motion-math'

describe('greetingTokens', () => {
  const at = new Date(2026, 11, 11, 9, 0)
  it('keeps every letter of the name (the "Brom" clipping bug)', () => {
    const tokens = greetingTokens('Good morning', 'Bromo')
    expect(tokens.map((t) => t.text).join('')).toBe(greeting(at, 'Bromo'))
    expect(tokens[tokens.length - 1]).toEqual({ text: 'Bromo', isName: true })
  })
  it('never splits a long or spaced name', () => {
    const name = 'Mary-Jane Oluwaseun Ade'
    const tokens = greetingTokens('Good evening', name)
    expect(tokens.filter((t) => t.isName)).toEqual([{ text: name, isName: true }])
    expect(tokens.map((t) => t.text).join('')).toBe(`Good evening, ${name}`)
  })
  it('works without a name and strips a leading @', () => {
    expect(greetingTokens('Good afternoon', '').map((t) => t.text)).toEqual(['Good ', 'afternoon'])
    expect(greetingTokens('Good afternoon', '@bromo981').pop()).toEqual({ text: 'bromo981', isName: true })
  })
})

describe('markPose (the 8 split-and-snap loop)', () => {
  it('rests joined, splits fully apart, then snaps back joined', () => {
    expect(markPose(0.2).sep).toBe(0)
    expect(markPose(0.72).sep).toBe(1)
    expect(Math.abs(markPose(0.97).sep)).toBeLessThan(1e-9)
  })
  it('overshoots past joined on the spring snap', () => {
    const min = Math.min(...Array.from({ length: 50 }, (_, i) => markPose(0.76 + i * 0.004).sep))
    expect(min).toBeLessThan(-0.05)
  })
  it('shakes on impact and is still at rest', () => {
    expect(markPose(0.3).rotate).toBe(0)
    const peak = Math.max(...Array.from({ length: 40 }, (_, i) => Math.abs(markPose(0.8 + i * 0.004).rotate)))
    expect(peak).toBeGreaterThan(3)
  })
  it('is seamless across the loop seam', () => {
    const a = markPose(0.9999)
    const b = markPose(0)
    expect(Math.abs(a.dy - b.dy)).toBeLessThan(0.001)
    expect(Math.abs(a.rotate - b.rotate)).toBeLessThan(0.01)
    expect(Math.abs(a.scale - b.scale)).toBeLessThan(0.001)
  })
})

describe('avatarPose', () => {
  it('floats, wiggles near the end of the loop, and the subtle one moves less', () => {
    expect(avatarPose(0.125, false).dy).toBeCloseTo(0.055)
    expect(Math.abs(avatarPose(0.125, true).dy)).toBeLessThan(Math.abs(avatarPose(0.125, false).dy))
    expect(avatarPose(0.3, false).rotate).toBe(0)
    expect(Math.abs(avatarPose(0.72, false).rotate)).toBeGreaterThan(1)
  })
  it('staggers avatars and wraps the clock', () => {
    expect(loopPhase(0)).toBe(0)
    expect(loopPhase(1)).not.toBe(loopPhase(2))
    expect(wrap01(-0.25)).toBeCloseTo(0.75)
    expect(wrap01(1.5)).toBeCloseTo(0.5)
  })
})
