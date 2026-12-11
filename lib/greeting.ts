/** Home greeting by the phone's local time. Pure, unit-tested. */
import { cleanName } from './settings'

export type DayPart = 'morning' | 'afternoon' | 'evening'

/** 05:00–11:59 morning, 12:00–16:59 afternoon, otherwise evening. */
export function dayPart(date: Date): DayPart {
  const h = date.getHours()
  if (h >= 5 && h < 12) return 'morning'
  if (h >= 12 && h < 17) return 'afternoon'
  return 'evening'
}

/** "Good evening, bromo981" (no @), or "Good evening" without a name. */
export function greeting(date: Date, name?: string | null): string {
  const n = cleanName(name ?? '')
  const base = `Good ${dayPart(date)}`
  return n ? `${base}, ${n}` : base
}

/** The greeting split for the animated header: { prefix: 'Good evening', name: 'bromo981' | '' }. */
export function greetingParts(date: Date, name?: string | null): { prefix: string; name: string } {
  return { prefix: `Good ${dayPart(date)}`, name: cleanName(name ?? '') }
}

/**
 * The animated greeting's pieces, in order: each word of the prefix (with its trailing space or
 * comma), then the whole name as one piece. Joined back together they equal `greeting()`, so no
 * letter is ever dropped; the name is never split, so it always renders in full.
 */
export function greetingTokens(prefix: string, name?: string | null): { text: string; isName: boolean }[] {
  const words = prefix.split(' ').filter(Boolean)
  const n = cleanName(name ?? '')
  const out = words.map((w, i) => ({
    text: i < words.length - 1 ? `${w} ` : n ? `${w}, ` : w,
    isName: false,
  }))
  if (n) out.push({ text: n, isName: true })
  return out
}
