/**
 * Teza8 CoinGecko proxy core. Runtime-agnostic (Cloudflare Workers + Node 18+).
 * - Holds the CoinGecko key server-side (env COINGECKO_API_KEY). The app never sees it.
 * - Only allowlisted endpoints and query params are forwarded.
 * - Responses are cached in memory for a short TTL to stay inside free-plan limits.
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
    // Short TTL: Circle payment quotes are priced from this endpoint and expire after 60 s.
    // On a paid plan (Analyst: 500 calls/min) the markets strip ticks every 10 s, so cache 10 s.
    ttl: 20,
    ttlPro: 10,
  },
  {
    pattern: /^\/simple\/token_price\/solana$/,
    params: ['contract_addresses', 'vs_currencies', 'include_24hr_change', 'precision'],
    required: ['contract_addresses', 'vs_currencies'],
    ttl: 60,
  },
  { pattern: /^\/simple\/supported_vs_currencies$/, params: [], ttl: 86400 },
  { pattern: /^\/search$/, params: ['query'], required: ['query'], ttl: 600 },
  // Trending coins for the AI assistant ("what's trending?")
  { pattern: /^\/search\/trending$/, params: [], ttl: 300 },
  {
    pattern: /^\/coins\/markets$/,
    params: ['vs_currency', 'ids', 'category', 'order', 'per_page', 'page', 'sparkline', 'price_change_percentage'],
    required: ['vs_currency'],
    ttl: 120,
  },
  {
    pattern: /^\/coins\/[a-z0-9-]{1,80}\/market_chart$/,
    params: ['vs_currency', 'days', 'interval'],
    required: ['vs_currency', 'days'],
    ttl: 300,
  },
  // GeckoTerminal onchain data (served by the CoinGecko API under /onchain)
  {
    pattern: /^\/onchain\/simple\/networks\/solana\/token_price\/[1-9A-HJ-NP-Za-km-z,]{32,600}$/,
    params: ['include_24hr_price_change'],
    ttl: 60,
  },
  { pattern: /^\/onchain\/networks\/solana\/tokens\/[1-9A-HJ-NP-Za-km-z]{32,44}$/, params: ['include'], ttl: 60 },
  // Scan before you buy: pools (liquidity, volume, buys/sells, age) and token info (authorities, GT score, holders)
  {
    pattern: /^\/onchain\/networks\/solana\/tokens\/[1-9A-HJ-NP-Za-km-z]{32,44}\/pools$/,
    params: ['include', 'page', 'sort'],
    ttl: 60,
  },
  { pattern: /^\/onchain\/networks\/solana\/tokens\/[1-9A-HJ-NP-Za-km-z]{32,44}\/info$/, params: [], ttl: 300 },
  // Discover: trending Solana pools
  { pattern: /^\/onchain\/networks\/solana\/trending_pools$/, params: ['include', 'page', 'duration'], ttl: 120 },
]

const MAX_IDS = 50

/** Cache TTL (seconds) for a path, or null if the path is not allowlisted. */
export function ttlFor(path) {
  return matchRoute(path)?.ttl ?? null
}

export function matchRoute(path) {
  return ROUTES.find((r) => r.pattern.test(path)) ?? null
}

/** Returns { ok, path, query } or { ok:false, status, error } */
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
  query.sort()
  return { ok: true, path, query, ttl: route.ttl, ttlPro: route.ttlPro ?? route.ttl }
}

/** demo -> api.coingecko.com + x-cg-demo-api-key; pro -> pro-api.coingecko.com + x-cg-pro-api-key */
export function upstreamFor(env) {
  const plan = String(env.COINGECKO_PLAN || 'demo').toLowerCase()
  const key = String(env.COINGECKO_API_KEY || '').trim()
  if (plan === 'pro') {
    return { base: 'https://pro-api.coingecko.com/api/v3', headers: key ? { 'x-cg-pro-api-key': key } : {} }
  }
  return { base: 'https://api.coingecko.com/api/v3', headers: key ? { 'x-cg-demo-api-key': key } : {} }
}

export function createCache(maxEntries = 500) {
  const map = new Map()
  return {
    get(key, now = Date.now()) {
      const e = map.get(key)
      if (!e) return null
      if (e.expires < now) {
        map.delete(key)
        return null
      }
      return e
    },
    set(key, value, ttlSeconds, now = Date.now()) {
      if (map.size >= maxEntries) map.delete(map.keys().next().value)
      map.set(key, { ...value, expires: now + ttlSeconds * 1000 })
    },
    size: () => map.size,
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
 * @param {{ fetch?: typeof fetch, cache?: ReturnType<typeof createCache>, now?: () => number }} deps
 */
export async function handle(request, env, deps = {}) {
  const doFetch = deps.fetch ?? fetch
  const cache = deps.cache ?? defaultCache
  const now = deps.now ?? Date.now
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
    })
  }
  const v = validateRequest(url.pathname, url.searchParams)
  if (!v.ok) return json(v.status, { error: v.error })
  if (String(env.COINGECKO_PLAN || 'demo').toLowerCase() === 'pro') v.ttl = v.ttlPro
  const qs = v.query.toString()
  const cacheKey = `${v.path}?${qs}`
  const hit = cache.get(cacheKey, now())
  if (hit)
    return new Response(hit.body, { status: hit.status, headers: { ...hit.headers, ...CORS, 'x-teza8-cache': 'HIT' } })
  const up = upstreamFor(env)
  let res
  try {
    res = await doFetch(`${up.base}${v.path}${qs ? `?${qs}` : ''}`, {
      headers: { accept: 'application/json', 'user-agent': 'teza8-proxy/1.0', ...up.headers },
    })
  } catch {
    return json(502, { error: 'Upstream unavailable' })
  }
  const body = await res.text()
  const headers = {
    'content-type': res.headers.get('content-type') || 'application/json',
    'cache-control': `public, max-age=${v.ttl}`,
  }
  if (res.status === 200) cache.set(cacheKey, { body, status: 200, headers }, v.ttl, now())
  if (res.status === 429)
    return json(
      429,
      { error: 'Rate limited by CoinGecko, try again shortly' },
      { 'retry-after': res.headers.get('retry-after') || '30' },
    )
  if (res.status === 401 || res.status === 403)
    return json(502, { error: 'Proxy is not authorised with CoinGecko (check COINGECKO_API_KEY / COINGECKO_PLAN)' })
  return new Response(body, { status: res.status, headers: { ...headers, ...CORS, 'x-teza8-cache': 'MISS' } })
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
    try {
      const audio = await ttsAudio(env.AI, text, speaker)
      return new Response(audio.body, {
        status: 200,
        headers: { 'content-type': audio.type, 'cache-control': 'public, max-age=86400', ...CORS },
      })
    } catch {
      return json(502, { error: 'Text to speech is unavailable right now' })
    }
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
    const res = await handle(new Request(`https://internal/api/v3${pathWithQuery}`), env, deps)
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
