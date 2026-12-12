/**
 * Pure gate for automatic checks (unit-tested): run when nothing ran in the last `minGapMs`,
 * unless `force` (a pull-to-refresh) asks for it now.
 */
export function shouldRunCheck(lastRunAt: number | null, now: number, minGapMs: number, force = false): boolean {
  if (force || lastRunAt === null) return true
  if (now < lastRunAt) return true // clock moved back
  return now - lastRunAt >= minGapMs
}
