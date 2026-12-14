/**
 * Every CoinGecko call the proxy makes goes through here (prices, Ask's tools, prediction settlement).
 *
 * Keyed first, keyless second: when the keyed call is refused (429 rate limit or monthly quota,
 * 401/403 bad or expired key), it is retried once against the public keyless API
 * (https://api.coingecko.com/api/v3, no key header). After a quota or auth refusal the key is
 * benched for a few minutes in this isolate, so a dead key does not double every call.
 */

export const PUBLIC_BASE = 'https://api.coingecko.com/api/v3'
/** How long a refused key is skipped (per isolate) before it is tried again. */
export const KEY_BENCH_MS = 5 * 60_000

/** demo -> api.coingecko.com + x-cg-demo-api-key; pro -> pro-api.coingecko.com + x-cg-pro-api-key */
export function upstreamFor(env) {
  const plan = String(env.COINGECKO_PLAN || 'demo').toLowerCase()
  const key = String(env.COINGECKO_API_KEY || '').trim()
  if (plan === 'pro') {
    return { base: 'https://pro-api.coingecko.com/api/v3', headers: key ? { 'x-cg-pro-api-key': key } : {} }
  }
  return { base: PUBLIC_BASE, headers: key ? { 'x-cg-demo-api-key': key } : {} }
}

const QUOTA_RE = /quota|exceed|rate.?limit|credits?|plan limit|too many/i

/** True when a keyed answer means "this key can't be used right now" (worth one keyless retry). */
export function keyRefused(status, body = '') {
  if (status === 401 || status === 403 || status === 429) return true
  return status >= 400 && status < 500 && status !== 404 && QUOTA_RE.test(String(body).slice(0, 600))
}

let benchedUntil = 0
/** Test hook: forget a benched key. */
export function resetKeyBench() {
  benchedUntil = 0
}

/**
 * GET `pathWithQuery` (e.g. "/simple/price?ids=solana&vs_currencies=usd") from CoinGecko.
 * Returns { status, body, contentType, keyless } with the body as text. Throws only when the
 * network itself fails on every attempt.
 */
export async function fetchCoinGecko(env, pathWithQuery, deps = {}) {
  const doFetch = deps.fetch ?? fetch
  const now = (deps.now ?? Date.now)()
  const up = upstreamFor(env)
  const hasKey = Object.keys(up.headers).length > 0
  const base = { accept: 'application/json', 'user-agent': 'teza8-proxy/1.0' }
  const get = async (root, headers) => {
    const res = await doFetch(`${root}${pathWithQuery}`, { headers: { ...base, ...headers } })
    return {
      status: res.status,
      body: await res.text(),
      contentType: res.headers.get('content-type') || 'application/json',
      retryAfter: res.headers.get('retry-after'),
    }
  }
  if (!hasKey || now < benchedUntil) {
    const r = await get(PUBLIC_BASE, {})
    return { ...r, keyless: true }
  }
  let keyed
  try {
    keyed = await get(up.base, up.headers)
  } catch (e) {
    // Network error on the keyed host: one keyless try before giving up.
    try {
      return { ...(await get(PUBLIC_BASE, {})), keyless: true }
    } catch {
      throw e
    }
  }
  if (!keyRefused(keyed.status, keyed.body)) return { ...keyed, keyless: false }
  // A plain per-minute 429 clears in a minute; quota and auth errors last, so bench the key longer.
  const lasting = keyed.status !== 429 || /month|quota|credit|plan/i.test(keyed.body)
  benchedUntil = now + (lasting ? KEY_BENCH_MS : 60_000)
  try {
    const free = await get(PUBLIC_BASE, {})
    if (free.status === 200) return { ...free, keyless: true }
    return { ...keyed, keyless: false, keylessStatus: free.status }
  } catch {
    return { ...keyed, keyless: false }
  }
}
