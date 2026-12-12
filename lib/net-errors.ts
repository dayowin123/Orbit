/**
 * Turns network and server failures into short human copy. Raw text such as
 * "fetch failed: java.net.UnknownHostException: Unable to resolve host ..." is never shown:
 * anything that looks like a transport, DNS, timeout or server failure becomes one calm line,
 * and the screen keeps its last data while queries retry with backoff. Pure, unit-tested.
 */

export const OFFLINE_COPY = "Can't reach Teza8 right now. Retrying…"
export const RPC_COPY = "Can't reach the Solana network right now. Retrying…"
export const GENERIC_COPY = 'Something went wrong. Please try again.'

const NETWORK_RE =
  /network request failed|fetch failed|failed to fetch|unknownhost|unable to resolve host|enotfound|eai_again|econn(refused|reset|aborted)|socket|timed? ?out|timeout|aborterror|aborted|ssl|certificate|java\.|javax\.|okhttp|host unreachable|no address associated|internet|offline|load failed/i
const SERVER_RE =
  /\b(50[0-9]|52[0-9]|429)\b|bad gateway|service unavailable|gateway time|rate limit|too many requests|upstream|internal error|unavailable right now|proxy is not authori[sz]ed/i
const RPC_RE = /\brpc\b|blockhash|getaccountinfo|getbalance|getsignatures|solana-rpc|mainnet-beta/i
/** Things a raw message must never show: stack traces, JSON blobs, Java class names, URLs. */
const UGLY_RE =
  /https?:\/\/|\bat [\w.$<>]+ \(|[{[]".+":|java\.|\bError: \w+Error|undefined is not|cannot read propert|null is not an object/i

const messageOf = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : String((e as { message?: unknown })?.message ?? e ?? '')

/** True for transport-level failures (no connection, DNS, timeout, server down) worth retrying. */
export function isNetworkError(e: unknown): boolean {
  const name = (e as { name?: string } | null)?.name ?? ''
  if (name === 'AbortError' || name === 'TimeoutError') return true
  const m = messageOf(e)
  return NETWORK_RE.test(m) || SERVER_RE.test(m)
}

/**
 * Short copy safe to put on screen. Readable messages Teza8 wrote itself ("Not enough SOL...")
 * pass through; network, server and anything technical-looking is replaced.
 */
export function friendlyError(e: unknown, fallback = GENERIC_COPY): string {
  if (!e) return ''
  const m = messageOf(e).trim()
  if (isNetworkError(e)) return RPC_RE.test(m) ? RPC_COPY : OFFLINE_COPY
  if (!m || UGLY_RE.test(m) || m.length > 220) return fallback
  return m
}

/** React Query retry rule: network failures retry up to 4 times, other errors once. */
export function shouldRetry(failureCount: number, e: unknown): boolean {
  return isNetworkError(e) ? failureCount < 4 : failureCount < 1
}

/** Backoff: 1 s, 2 s, 4 s, 8 s, capped at 15 s. */
export function retryDelay(attempt: number): number {
  return Math.min(15_000, 1000 * 2 ** Math.max(0, attempt))
}
