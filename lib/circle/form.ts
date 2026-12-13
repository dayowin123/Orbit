/**
 * Pure helpers for the New Circle and Edit Circle forms: the custom "every N days" box and the
 * first-round date stepper. Round dates are UTC days (YYYY-MM-DD), same as lib/circle/rounds.ts.
 */
import { Cadence, cadenceDays, cadenceFromDays, isCustomCadence, MAX_CUSTOM_DAYS, MIN_CUSTOM_DAYS } from './types'

const DAY_MS = 86_400_000
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export type CadenceChoice = 'weekly' | 'biweekly' | 'custom'

/** Which chip a saved cadence shows as, and the days to prefill in the custom box. */
export function choiceOf(c: Cadence): { choice: CadenceChoice; days: string } {
  if (isCustomCadence(c)) return { choice: 'custom', days: String(cadenceDays(c)) }
  return { choice: c === 'biweekly' ? 'biweekly' : 'weekly', days: '' }
}

/** Reads the custom box: a whole number of days from 1 to 365. */
export function parseCustomDays(text: string): { days: number } | { error: string } {
  const t = text.trim()
  if (!t) return { error: 'Type how many days between contributions' }
  if (!/^\d{1,3}$/.test(t)) return { error: `Use a whole number of days from ${MIN_CUSTOM_DAYS} to ${MAX_CUSTOM_DAYS}` }
  const n = Number(t)
  if (n < MIN_CUSTOM_DAYS || n > MAX_CUSTOM_DAYS)
    return { error: `Use a whole number of days from ${MIN_CUSTOM_DAYS} to ${MAX_CUSTOM_DAYS}` }
  return { days: n }
}

/** The cadence the form will save, or a readable error. */
export function cadenceFromForm(choice: CadenceChoice, customDays: string): { cadence: Cadence } | { error: string } {
  if (choice !== 'custom') return { cadence: choice }
  const r = parseCustomDays(customDays)
  if ('error' in r) return r
  return { cadence: cadenceFromDays(r.days) }
}

export const todayIso = (now = Date.now()): string => new Date(now).toISOString().slice(0, 10)

/** `iso` moved by `days` (UTC). */
export function addDaysIso(iso: string, days: number): string {
  if (!DATE_RE.test(iso)) return iso
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

/** "Tue, Dec 15, 2026" for a YYYY-MM-DD date. */
export function friendlyDate(iso: string): string {
  if (!DATE_RE.test(iso)) return iso
  const d = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return iso
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`
}

/** "Today", "Tomorrow", "In 5 days" relative to `today`, or '' for other dates. */
export function relativeDay(iso: string, today: string): string {
  if (!DATE_RE.test(iso) || !DATE_RE.test(today)) return ''
  const diff = Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff > 1 && diff <= 60) return `In ${diff} days`
  return ''
}

/** Null when `iso` is a real date from `min` (default today) to a year after it, else a reason. */
export function checkFirstRound(iso: string, min: string = todayIso()): string | null {
  if (!DATE_RE.test(iso) || Number.isNaN(Date.parse(`${iso}T00:00:00Z`))) return 'Pick a valid date'
  if (addDaysIso(iso, 0) !== iso) return 'Pick a valid date'
  if (iso < min) return 'Pick today or a later date'
  if (iso > addDaysIso(min, 366)) return 'Pick a date within the next year'
  return null
}
