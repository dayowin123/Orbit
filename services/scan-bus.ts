/** Tiny one-shot channel so the scanner screen can hand a result back to the screen that opened it. */
type Handler = (data: string) => void
let pending: Handler | null = null

export function expectScan(handler: Handler) {
  pending = handler
}
export function deliverScan(data: string): boolean {
  const h = pending
  pending = null
  if (h) {
    h(data)
    return true
  }
  return false
}
export function cancelScan() {
  pending = null
}
