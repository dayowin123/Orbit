/**
 * Teza8 CoinGecko proxy core. Runtime-agnostic (Cloudflare Workers + Node 18+).
 * - Holds the CoinGecko key server-side (env COINGECKO_API_KEY). The app never sees it.
 * - Only allowlisted endpoints and query params are forwarded.
 * - Responses are cached (isolate memory + the Cloudflare Cache API shared across isolates) for
 *   TTLs that match how often CoinGecko refreshes each value, to stay inside the free Demo quota.
 * - A refused key (quota, 429, 401/403) is retried keyless once; if CoinGecko still fails, the last
 *   good answer (up to 24 h old) is served with x-teza8-cache: STALE instead of an error.
 */

import { handleCircles, memoryStore } from './circles.mjs'
import {
  chatTurn,
  CHAT_MODEL,
  createRateLimiter,
  DEFAULT_VOICE,
  LIMITS,
  sanitizeContext,
  sanitizeMessages,
  ttsAudio,
  TTS_VOICES,
} from './ai.mjs'
import { handlePred } from './predict.mjs'
import { handleJoin } from './join.mjs'
import { handleIdentity } from './identity.mjs'
import { fetchCoinGecko, keyRefused } from './upstream.mjs'

/**
 * Cache TTLs, in seconds. `ttl` is the free Demo plan (10,000 calls a month, so values change only
 * as often as CoinGecko itself refreshes them); `ttlPro` is a paid plan. Every good answer is also
 * kept for STALE_TTL_S and served (x-teza8-cache: STALE) when CoinGecko refuses or fails.
 */
export const STALE_TTL_S = 86_400

/** market_chart: CoinGecko returns 5-minute points for 1 day, hourly up to 90 days, daily beyond. */
function chartTtl(query) {
  const d = Number(query.get('days'))
  if (!Number.isFinite(d) || d <= 1) return 300
  if (d <= 7) return 1800
  if (d <= 90) return 3600
  return 21_600
}

export const ROUTES = [
  { pattern: /^\/ping$/, params: [], ttl: 30 },
  {
    pattern: /^\/simple\/price$/,
    params: [
      'ids',
      'vs_currencies',
      'include_24hr_change',
      'include_market_cap',
      'include_last_updated_at',
      'precision',
    ],
    required: ['ids', 'vs_currencies'],
    // Demo: CoinGecko's public/Demo API itself refreshes simple/price about every 60 s, so a shorter
    // cache only re-buys the same number. Circle quotes (valid 60 s) ask the proxy for a copy no
    // older than QUOTE_MAX_AGE (the app reads x-teza8-age), so a quote is never priced from an old
    // or stale copy. Paid plan (Analyst: 500 calls/min): the markets strip ticks every 10 s.
    ttl: 60,
    ttlPro: 10,
  },
  {
    pattern: /^\/simple\/token_price\/solana$/,
    params: ['contract_addresses', 'vs_currencies', 'include_24hr_change', 'precision'],
    required: ['contract_addresses', 'vs_currencies'],
    ttl: 180,
    ttlPro: 60,
  },
  { pattern: /^\/simple\/supported_vs_currencies$/, params: [], ttl: 86400 },
  { pattern: /^\/search$/, params: ['query'], required: ['query'], ttl: 3600, ttlPro: 600 },
  // Trending coins for the AI assistant ("what's trending?")
  { pattern: /^\/search\/trending$/, params: [], ttl: 900, ttlPro: 300 },
  {
    pattern: /^\/coins\/markets$/,
    params: ['vs_currency', 'ids', 'category', 'order', 'per_page', 'page', 'sparkline', 'price_change_percentage'],
    required: ['vs_currency'],
    ttl: 300,
    ttlPro: 120,
  },
  {
    pattern: /^\/coins\/[a-z0-9-]{1,80}\/market_chart$/,
    params: ['vs_currency', 'days', 'interval'],
    required: ['vs_currency', 'days'],
    ttl: 300,
    ttlOf: chartTtl,
    ttlPro: 300,
  },
  // GeckoTerminal onchain data (served by the CoinGecko API under /onchain)
  {
    pattern: /^\/onchain\/simple\/networks\/solana\/token_price\/[1-9A-HJ-NP-Za-km-z,]{32,600}$/,
    params: ['include_24hr_price_change'],
    ttl: 120,
    ttlPro: 60,
  },
  {
    pattern: /^\/onchain\/networks\/solana\/tokens\/[1-9A-HJ-NP-Za-km-z]{32,44}$/,
    params: ['include'],
    ttl: 120,
    ttlPro: 60,
  },
  // Scan before you buy: pools (liquidity, volume, buys/sells, age) and token info (authorities, GT score, holders)
  {
    pattern: /^\/onchain\/networks\/solana\/tokens\/[1-9A-HJ-NP-Za-km-z]{32,44}\/pools$/,
    params: ['include', 'page', 'sort'],
    ttl: 120,
    ttlPro: 60,
  },
  {
    pattern: /^\/onchain\/networks\/solana\/tokens\/[1-9A-HJ-NP-Za-km-z]{32,44}\/info$/,
    params: [],
    ttl: 3600,
    ttlPro: 300,
  },
  // Discover: trending Solana pools
  {
    pattern: /^\/onchain\/networks\/solana\/trending_pools$/,
    params: ['include', 'page', 'duration'],
    ttl: 300,
    ttlPro: 120,
  },
]

const MAX_IDS = 50
/** List params whose order does not change the answer: sorted and de-duplicated for more cache hits. */
const SET_PARAMS = ['ids', 'vs_currencies', 'contract_addresses']

/** Demo cache TTL (seconds) for a path, or null if the path is not allowlisted. */
export function ttlFor(path, query = new URLSearchParams()) {
  const r = matchRoute(path)
  if (!r) return null
  return r.ttlOf ? r.ttlOf(query) : r.ttl
}

export function matchRoute(path) {
  return ROUTES.find((r) => r.pattern.test(path)) ?? null
}

/** Returns { ok, path, query, ttl, ttlPro } or { ok:false, status, error } */
export function validateRequest(pathname, searchParams) {
  const prefix = '/api/v3'
  if (!pathname.startsWith(prefix + '/')) return { ok: false, status: 404, error: 'Not found' }
  const path = pathname.slice(prefix.length)
  const route = matchRoute(path)
  if (!route) return { ok: false, status: 403, error: 'Endpoint not allowed' }
  const query = new URLSearchParams()
  for (const [k, v] of searchParams) {
    if (!route.params.includes(k)) return { ok: false, status: 400, error: `Parameter not allowed: ${k}` }
    if (v.length > 2000) return { ok: false, status: 400, error: `Parameter too long: ${k}` }
    query.set(k, v)
  }
  for (const k of route.required ?? []) {
    if (!query.get(k)) return { ok: false, status: 400, error: `Missing parameter: ${k}` }
  }
  for (const k of ['ids', 'contract_addresses']) {
    const v = query.get(k)
    if (v && v.split(',').length > MAX_IDS) return { ok: false, status: 400, error: `Too many values in ${k}` }
  }
  for (const k of SET_PARAMS) {
    const v = query.get(k)
    if (v) {
      const parts = v.split(',').filter(Boolean)
      // contract addresses are case-sensitive base58; ids and currencies are lowercase on CoinGecko
      const norm = k === 'contract_addresses' ? parts : parts.map((x) => x.toLowerCase())
      query.set(k, [...new Set(norm)].sort().join(','))
    }
  }
  query.sort()
  const ttl = route.ttlOf ? route.ttlOf(query) : route.ttl
  return { ok: true, path, query, ttl, ttlPro: route.ttlPro ?? ttl }
}

export { upstreamFor } from './upstream.mjs'

/**
 * Per-isolate memory cache. Each entry is fresh for its TTL and kept as a stale fallback for
 * `staleSeconds` (served only when CoinGecko refuses or fails).
 */
export function createCache(maxEntries = 500) {
  const map = new Map()
  return {
    /** Fresh entry or null. */
    get(key, now = Date.now()) {
      const e = map.get(key)
      if (!e) return null
      if (e.expires < now) {
        if (e.staleUntil < now) map.delete(key)
        return null
      }
      return e
    },
    /** Entry within its stale window (fresh or not), or null. */
    getStale(key, now = Date.now()) {
      const e = map.get(key)
      if (!e) return null
      if (e.staleUntil < now) {
        map.delete(key)
        return null
      }
      return e
    },
    set(key, value, ttlSeconds, now = Date.now(), staleSeconds = 0) {
      if (map.has(key)) map.delete(key)
      else if (map.size >= maxEntries) map.delete(map.keys().next().value)
      const at = value.storedAt ?? now
      map.set(key, {
        ...value,
        storedAt: at,
        expires: at + ttlSeconds * 1000,
        staleUntil: at + Math.max(ttlSeconds, staleSeconds) * 1000,
      })
    },
    size: () => map.size,
  }
}

/**
 * Shared cache across isolates: the Cloudflare Cache API (caches.default, per data centre).
 * Undefined in Node (server.mjs, tests), where the memory cache works alone.
 */
function defaultEdge() {
  try {
    return globalThis.caches?.default ?? null
  } catch {
    return null
  }
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
}

const localCircleStore = memoryStore()

/** Circle sync goes to the CircleHub Durable Object when bound, else to an in-memory store (Node server, tests). */
async function handleCircleSync(request, env, deps) {
  if (env.CIRCLE_HUB) {
    try {
      const stub = env.CIRCLE_HUB.get(env.CIRCLE_HUB.idFromName('hub'))
      const res = await stub.fetch(request)
      return new Response(res.body, {
        status: res.status,
        headers: { 'content-type': 'application/json; charset=utf-8', ...CORS },
      })
    } catch {
      return json(502, { error: 'Circle sync is unavailable right now' })
    }
  }
  const r = await handleCircles(request, deps.circleStore ?? localCircleStore, deps.now ? deps.now() : Date.now())
  return json(r.status, r.body)
}

function json(status, body, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...CORS, ...extra },
  })
}

/**
 * Main handler. `deps.fetch` is injectable for tests.
 * @param {Request} request
 * @param {Record<string,string>} env
 * @param {{ fetch?: typeof fetch, cache?: ReturnType<typeof createCache>, edge?: Cache | null, now?: () => number, waitUntil?: (p: Promise<unknown>) => void }} deps
 */
export async function handle(request, env, deps = {}) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  const url = new URL(request.url)
  if (url.pathname === '/ai/chat' || url.pathname === '/ai/tts') return handleAi(request, url, env, deps)
  if (url.pathname.startsWith('/circles/')) return handleCircleSync(request, env, deps)
  if (request.method !== 'GET') return json(405, { error: 'Method not allowed' })
  const identity = handleIdentity(url, env)
  if (identity) return identity
  if (url.pathname === '/join' || url.pathname === '/join/') return handleJoin(url)
  if (url.pathname.startsWith('/pred/')) {
    try {
      return await handlePred(url, env, deps, json)
    } catch {
      return json(502, { error: 'Prediction rounds are unavailable right now' })
    }
  }
  if (url.pathname === '/' || url.pathname === '/health') {
    return json(200, {
      ok: true,
      service: 'orbit-coingecko-proxy',
      plan: String(env.COINGECKO_PLAN || 'demo'),
      hasKey: Boolean((env.COINGECKO_API_KEY || '').trim()),
      ai: Boolean(env.AI),
      predictions: Boolean((env.PRED_ESCROW_SECRET || '').trim()),
      circles: Boolean(env.CIRCLE_HUB),
      assetLinks: Boolean((env.ANDROID_CERT_SHA256 || '').trim()),
      voiceBackup: Boolean((env.DEEPGRAM_API_KEY || '').trim()),
    })
  }
  const v = validateRequest(url.pathname, url.searchParams)
  if (!v.ok) return json(v.status, { error: v.error })
  return proxyCoinGecko(url, v, env, deps)
}

const inflight = new Map()
/** After CoinGecko fails for a key, its stale copy is served without retrying for this long. */
export const FAIL_COOLDOWN_MS = 30_000
const failedUntil = new Map()

function edgeKey(origin, kind, cacheKey) {
  return `${origin}/__teza8-cache/v2/${kind}${cacheKey}`
}

function served(entry, kind, now, ttl) {
  const age = Math.max(0, Math.round((now - (entry.storedAt ?? now)) / 1000))
  const headers = {
    'content-type': entry.headers?.['content-type'] || 'application/json',
    'cache-control': `public, max-age=${kind === 'STALE' ? 0 : Math.max(1, ttl - age)}`,
    ...CORS,
    'x-teza8-cache': kind,
    'x-teza8-age': String(age),
  }
  if (entry.keyless) headers['x-teza8-source'] = 'keyless'
  return new Response(entry.body, { status: 200, headers })
}

async function edgeRead(edge, key) {
  if (!edge) return null
  try {
    const r = await edge.match(key)
    if (!r) return null
    return {
      body: await r.text(),
      storedAt: Number(r.headers.get('x-teza8-stored-at')) || 0,
      keyless: r.headers.get('x-teza8-source') === 'keyless',
      headers: { 'content-type': r.headers.get('content-type') || 'application/json' },
    }
  } catch {
    return null
  }
}

function edgeWrite(edge, deps, key, entry, seconds) {
  if (!edge) return
  const p = Promise.resolve()
    .then(() =>
      edge.put(
        key,
        new Response(entry.body, {
          status: 200,
          headers: {
            'content-type': entry.headers['content-type'],
            'cache-control': `public, max-age=${seconds}`,
            'x-teza8-stored-at': String(entry.storedAt),
            ...(entry.keyless ? { 'x-teza8-source': 'keyless' } : {}),
          },
        }),
      ),
    )
    .catch(() => {})
  if (deps.waitUntil) deps.waitUntil(p)
  return p
}

/**
 * Allowlisted CoinGecko GET with three cache layers: this isolate's memory, the data centre's
 * Cache API (shared by every isolate), then CoinGecko (keyed, else keyless). When CoinGecko
 * refuses or fails, the last good answer (up to STALE_TTL_S old) is served as STALE.
 */
async function proxyCoinGecko(url, v, env, deps) {
  const cache = deps.cache ?? defaultCache
  const now = deps.now ?? Date.now
  const edge = 'edge' in deps ? deps.edge : defaultEdge()
  const ttl = String(env.COINGECKO_PLAN || 'demo').toLowerCase() === 'pro' ? v.ttlPro : v.ttl
  const qs = v.query.toString()
  const cacheKey = `${v.path}?${qs}`
  const t0 = now()

  const hit = cache.get(cacheKey, t0)
  if (hit) return served(hit, 'HIT', t0, ttl)

  const freshKey = edgeKey(url.origin, 'fresh', cacheKey)
  const staleKey = edgeKey(url.origin, 'stale', cacheKey)
  const shared = await edgeRead(edge, freshKey)
  if (shared && t0 - shared.storedAt <= ttl * 1000) {
    cache.set(cacheKey, shared, ttl, t0, STALE_TTL_S)
    return served(shared, 'HIT', t0, ttl)
  }

  // CoinGecko just failed for this key: serve the stale copy for a short while without asking again.
  if ((failedUntil.get(cacheKey) ?? 0) > t0) {
    const old = cache.getStale(cacheKey, t0)
    if (old) return served(old, 'STALE', t0, ttl)
  }

  // One upstream call per key at a time in this isolate (a burst of identical requests shares it).
  let job = inflight.get(cacheKey)
  if (!job) {
    job = fetchCoinGecko(env, `${v.path}${qs ? `?${qs}` : ''}`, deps)
      .catch(() => null)
      .finally(() => inflight.delete(cacheKey))
    inflight.set(cacheKey, job)
  }
  const up = await job
  const t1 = now()

  if (up && up.status === 200) {
    const entry = {
      body: up.body,
      status: 200,
      headers: { 'content-type': up.contentType },
      keyless: up.keyless,
      storedAt: t1,
    }
    cache.set(cacheKey, entry, ttl, t1, STALE_TTL_S)
    failedUntil.delete(cacheKey)
    edgeWrite(edge, deps, freshKey, entry, ttl)
    edgeWrite(edge, deps, staleKey, entry, STALE_TTL_S)
    const res = served(entry, 'MISS', t1, ttl)
    res.headers.set('cache-control', `public, max-age=${ttl}`)
    return res
  }

  // Refused (rate limit, quota, bad key), server error or no network: serve the last good copy.
  const failed = !up || keyRefused(up.status, up.body) || up.status >= 500
  if (failed) {
    if (failedUntil.size > 500) failedUntil.delete(failedUntil.keys().next().value)
    failedUntil.set(cacheKey, t1 + FAIL_COOLDOWN_MS)
    const old = cache.getStale(cacheKey, t1) ?? (await edgeRead(edge, staleKey)) ?? shared
    if (old && t1 - old.storedAt <= STALE_TTL_S * 1000) return served(old, 'STALE', t1, ttl)
  }
  if (!up) return json(502, { error: 'Upstream unavailable' })
  if (up.status === 429)
    return json(
      429,
      { error: 'Rate limited by CoinGecko, try again shortly' },
      { 'retry-after': up.retryAfter || '30' },
    )
  if (up.status === 401 || up.status === 403)
    return json(502, { error: 'Proxy is not authorised with CoinGecko (check COINGECKO_API_KEY / COINGECKO_PLAN)' })
  return new Response(up.body, {
    status: up.status,
    headers: { 'content-type': up.contentType, 'cache-control': 'no-store', ...CORS, 'x-teza8-cache': 'MISS' },
  })
}

const defaultCache = createCache()
const defaultChatLimiter = createRateLimiter(LIMITS.chatPerMinute)
const defaultTtsLimiter = createRateLimiter(LIMITS.ttsPerMinute)

async function readJsonBody(request) {
  const declared = Number(request.headers.get('content-length') || 0)
  if (declared > LIMITS.maxBodyBytes) return { ok: false, status: 413, error: 'Request too large' }
  const text = await request.text()
  if (text.length > LIMITS.maxBodyBytes) return { ok: false, status: 413, error: 'Request too large' }
  try {
    return { ok: true, body: JSON.parse(text || '{}') }
  } catch {
    return { ok: false, status: 400, error: 'Body must be JSON' }
  }
}

/** /ai/chat and /ai/tts. Needs the Workers AI binding (wrangler.toml: [ai] binding = "AI"). */
async function handleAi(request, url, env, deps) {
  const now = deps.now ?? Date.now
  if (!env.AI) return json(503, { error: 'AI is not configured on this proxy' })
  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'anon'
  const isTts = url.pathname === '/ai/tts'
  const limiter = isTts ? (deps.ttsLimiter ?? defaultTtsLimiter) : (deps.chatLimiter ?? defaultChatLimiter)

  if (isTts) {
    let text
    let voice
    if (request.method === 'GET') {
      text = url.searchParams.get('text')
      voice = url.searchParams.get('voice')
    } else if (request.method === 'POST') {
      const b = await readJsonBody(request)
      if (!b.ok) return json(b.status, { error: b.error })
      text = b.body.text
      voice = b.body.voice
    } else return json(405, { error: 'Method not allowed' })
    text = typeof text === 'string' ? text.trim() : ''
    if (!text) return json(400, { error: 'Missing text' })
    if (text.length > LIMITS.maxTtsChars)
      return json(413, { error: `Text longer than ${LIMITS.maxTtsChars} characters` })
    const speaker = TTS_VOICES.includes(voice) ? voice : DEFAULT_VOICE
    const rl = limiter.check(ip, now())
    if (!rl.ok) return json(429, { error: 'Too many requests, slow down' }, { 'retry-after': String(rl.retryAfter) })
    const send = (audio, via) =>
      new Response(audio.body, {
        status: 200,
        headers: {
          'content-type': audio.type,
          'cache-control': 'public, max-age=86400',
          'x-teza8-tts': via,
          ...CORS,
        },
      })
    try {
      return send(await ttsAudio(env.AI, text, speaker), 'cloudflare')
    } catch {}
    // Backup: the same Aura voice straight from Deepgram when the free Workers AI day is used up.
    const dgKey = (env.DEEPGRAM_API_KEY || '').trim()
    if (dgKey) {
      try {
        const res = await (deps.fetch ?? fetch)(
          `https://api.deepgram.com/v1/speak?model=aura-${speaker}-en&encoding=mp3`,
          {
            method: 'POST',
            headers: { authorization: `Token ${dgKey}`, 'content-type': 'application/json' },
            body: JSON.stringify({ text }),
          },
        )
        if (res.ok) return send({ body: res.body, type: res.headers.get('content-type') || 'audio/mpeg' }, 'deepgram')
      } catch {}
    }
    return json(502, { error: 'Text to speech is unavailable right now' })
  }

  if (request.method !== 'POST') return json(405, { error: 'Method not allowed' })
  const b = await readJsonBody(request)
  if (!b.ok) return json(b.status, { error: b.error })
  const m = sanitizeMessages(b.body.messages)
  if (!m.ok) return json(400, { error: m.error })
  const c = sanitizeContext(b.body.context)
  if (!c.ok) return json(413, { error: c.error })
  const rl = limiter.check(ip, now())
  if (!rl.ok) return json(429, { error: 'Too many requests, slow down' }, { 'retry-after': String(rl.retryAfter) })

  // CoinGecko tools reuse this proxy's allowlist, key handling and cache.
  const cg = async (pathWithQuery) => {
    const res = await handle(new Request(`${url.origin}/api/v3${pathWithQuery}`), env, deps)
    if (!res.ok) throw new Error(`CoinGecko ${res.status}`)
    return res.json()
  }
  try {
    const out = await chatTurn({ ai: env.AI, cg, messages: m.messages, contextJson: c.json, now: new Date(now()) })
    return json(200, { ...out, model: CHAT_MODEL })
  } catch {
    return json(502, { error: 'The assistant is unavailable right now' })
  }
}
