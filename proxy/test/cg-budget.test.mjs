// CoinGecko budget: shared cache across isolates, stale fallback, keyless fallback, settlement memo.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createCache, FAIL_COOLDOWN_MS, handle, STALE_TTL_S, validateRequest } from '../src/core.mjs'
import { fetchCoinGecko, keyRefused, KEY_BENCH_MS, resetKeyBench } from '../src/upstream.mjs'
import { priceAt, PRICE_RETRY_MS, resetPriceMemo } from '../src/predict.mjs'

const KEY = 'secret-demo-key'
const env = { COINGECKO_API_KEY: KEY, COINGECKO_PLAN: 'demo' }
const PATH = '/api/v3/simple/price?ids=solana&vs_currencies=usd'
const req = (path = PATH) => new Request(`https://proxy.test${path}`)

/** Fake CoinGecko: `plan(url, headers)` returns [status, body]. Records every call. */
function fakeCg(plan) {
  const calls = []
  const fn = async (url, init) => {
    const keyed = Boolean(init?.headers?.['x-cg-demo-api-key'] || init?.headers?.['x-cg-pro-api-key'])
    calls.push({ url, keyed })
    const [status, body] = plan(url, keyed, calls.length)
    return new Response(body, { status, headers: { 'content-type': 'application/json' } })
  }
  fn.calls = calls
  return fn
}

/** In-memory stand-in for caches.default (shared by every "isolate" in a test). */
function fakeEdge() {
  const store = new Map()
  return {
    store,
    async match(key) {
      const e = store.get(String(key))
      return e ? new Response(e.body, { headers: e.headers }) : undefined
    },
    async put(key, res) {
      store.set(String(key), { body: await res.text(), headers: Object.fromEntries(res.headers) })
    },
  }
}

const ok = (usd = 200) => [200, JSON.stringify({ solana: { usd } })]

beforeEach(() => {
  resetKeyBench()
  resetPriceMemo()
})

test('Cache API is shared across isolates: a second isolate is served without calling CoinGecko', async () => {
  const f = fakeCg(() => ok())
  const edge = fakeEdge()
  const t = 1_000_000
  const a = await handle(req(), env, { fetch: f, cache: createCache(), edge, now: () => t })
  assert.equal(a.headers.get('x-teza8-cache'), 'MISS')
  await new Promise((r) => setTimeout(r, 0))
  const b = await handle(req(), env, { fetch: f, cache: createCache(), edge, now: () => t + 30_000 })
  assert.equal(b.headers.get('x-teza8-cache'), 'HIT')
  assert.equal(b.headers.get('x-teza8-age'), '30')
  assert.deepEqual(await b.json(), { solana: { usd: 200 } })
  assert.equal(f.calls.length, 1)
  // past the TTL the edge copy is not fresh any more
  await handle(req(), env, { fetch: f, cache: createCache(), edge, now: () => t + 61_000 })
  assert.equal(f.calls.length, 2)
})

test('edge writes go through waitUntil when the Worker passes it', async () => {
  const waits = []
  await handle(req(), env, {
    fetch: fakeCg(() => ok()),
    cache: createCache(),
    edge: fakeEdge(),
    waitUntil: (p) => waits.push(p),
  })
  assert.equal(waits.length, 2) // fresh copy + 24 h stale copy
  await Promise.all(waits)
})

test('no caches global (Node, tests): works on the memory cache alone', async () => {
  const f = fakeCg(() => ok())
  const cache = createCache()
  await handle(req(), env, { fetch: f, cache })
  const r = await handle(req(), env, { fetch: f, cache })
  assert.equal(r.headers.get('x-teza8-cache'), 'HIT')
  assert.equal(f.calls.length, 1)
})

test('a broken Cache API never breaks prices', async () => {
  const edge = {
    match: async () => {
      throw new Error('boom')
    },
    put: async () => {
      throw new Error('boom')
    },
  }
  const r = await handle(req(), env, { fetch: fakeCg(() => ok()), cache: createCache(), edge })
  assert.equal(r.status, 200)
})

test('keyed 429 (quota) retries once keyless and benches the key', async () => {
  const f = fakeCg((url, keyed) => (keyed ? [429, '{"status":{"error_message":"monthly quota exceeded"}}'] : ok(150)))
  let t = 5_000_000
  const deps = { fetch: f, cache: createCache(), edge: null, now: () => t }
  const r = await handle(req(), env, deps)
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('x-teza8-source'), 'keyless')
  assert.deepEqual(await r.json(), { solana: { usd: 150 } })
  assert.deepEqual(
    f.calls.map((c) => c.keyed),
    [true, false],
  )
  assert.equal(f.calls[1].url, 'https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd')
  // benched: the next miss goes straight to the keyless API (one call, not two)
  t += 120_000
  await handle(req('/api/v3/simple/price?ids=bitcoin&vs_currencies=usd'), env, deps)
  assert.deepEqual(
    f.calls.map((c) => c.keyed),
    [true, false, false],
  )
  // after the bench the key is tried again (the new key may be in place)
  t += KEY_BENCH_MS
  await handle(req('/api/v3/simple/price?ids=ethereum&vs_currencies=usd'), env, deps)
  assert.equal(f.calls.at(-2).keyed, true)
})

test('keyed 401 and 403 also fall back to keyless', async () => {
  for (const status of [401, 403]) {
    resetKeyBench()
    const f = fakeCg((url, keyed) => (keyed ? [status, '{"error":"invalid key"}'] : ok(99)))
    const r = await handle(req(), env, { fetch: f, cache: createCache(), edge: null })
    assert.equal(r.status, 200, String(status))
    assert.equal(f.calls.length, 2)
  }
})

test('keyRefused: 429/401/403 and quota messages, not 404s', () => {
  assert.equal(keyRefused(429), true)
  assert.equal(keyRefused(401), true)
  assert.equal(keyRefused(403), true)
  assert.equal(keyRefused(400, '{"error":"You have exceeded your monthly credits"}'), true)
  assert.equal(keyRefused(404, 'quota'), false)
  assert.equal(keyRefused(400, '{"error":"invalid vs_currency"}'), false)
  assert.equal(keyRefused(200), false)
})

test('a 200 never triggers a keyless retry, and the key is never sent keyless', async () => {
  const f = fakeCg(() => ok())
  const r = await fetchCoinGecko(env, '/ping', { fetch: f })
  assert.equal(r.status, 200)
  assert.equal(r.keyless, false)
  assert.equal(f.calls.length, 1)
})

test('stale fallback: CoinGecko refuses after the TTL, the last good answer is served as STALE', async () => {
  let fail = false
  const f = fakeCg(() => (fail ? [429, '{"error":"rate limited"}'] : ok(210)))
  let t = 10_000_000
  const deps = { fetch: f, cache: createCache(), edge: null, now: () => t }
  await handle(req(), env, deps)
  fail = true
  t += 3_600_000
  const r = await handle(req(), env, deps)
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('x-teza8-cache'), 'STALE')
  assert.equal(r.headers.get('x-teza8-age'), '3600')
  assert.deepEqual(await r.json(), { solana: { usd: 210 } })
  // older than 24 h: no stale copy, the error goes through
  t += STALE_TTL_S * 1000
  const late = await handle(req(), env, deps)
  assert.equal(late.status, 429)
})

test('stale fallback also covers network failures and 5xx, and comes from the shared cache in a new isolate', async () => {
  let mode = 'ok'
  const f = async (url, init) => {
    if (mode === 'down') throw new Error('network')
    if (mode === '500') return new Response('oops', { status: 500 })
    return fakeCg(() => ok(321))(url, init)
  }
  const edge = fakeEdge()
  let t = 20_000_000
  await handle(req(), env, { fetch: f, cache: createCache(), edge, now: () => t })
  await new Promise((r) => setTimeout(r, 0))
  t += 600_000
  for (mode of ['down', '500']) {
    const r = await handle(req(), env, { fetch: f, cache: createCache(), edge, now: () => t })
    assert.equal(r.status, 200, mode)
    assert.equal(r.headers.get('x-teza8-cache'), 'STALE', mode)
    assert.deepEqual(await r.json(), { solana: { usd: 321 } })
  }
})

test('bad requests upstream (404) are passed through, never replaced by a stale copy', async () => {
  let status = 200
  const f = fakeCg(() => (status === 200 ? ok() : [404, '{"error":"coin not found"}']))
  let t = 0
  const deps = { fetch: f, cache: createCache(), edge: null, now: () => t }
  await handle(req(), env, deps)
  status = 404
  t = 120_000
  const r = await handle(req(), env, deps)
  assert.equal(r.status, 404)
})

test('ids and currencies are sorted and de-duplicated, so the same set shares one cache entry', async () => {
  const v = validateRequest(
    '/api/v3/simple/price',
    new URLSearchParams('ids=solana,Bitcoin,solana&vs_currencies=usd,eur'),
  )
  assert.equal(v.query.get('ids'), 'bitcoin,solana')
  assert.equal(v.query.get('vs_currencies'), 'eur,usd')
  const f = fakeCg(() => ok())
  const deps = { fetch: f, cache: createCache(), edge: null }
  await handle(req('/api/v3/simple/price?ids=solana,bitcoin&vs_currencies=usd'), env, deps)
  const r = await handle(req('/api/v3/simple/price?ids=bitcoin,solana&vs_currencies=usd'), env, deps)
  assert.equal(r.headers.get('x-teza8-cache'), 'HIT')
  assert.equal(f.calls.length, 1)
})

test('identical concurrent misses share one upstream call', async () => {
  let release
  const gate = new Promise((r) => (release = r))
  const f = fakeCg(() => ok())
  const slow = async (u, i) => {
    await gate
    return f(u, i)
  }
  const deps = { fetch: slow, cache: createCache(), edge: null }
  const all = Promise.all([handle(req(), env, deps), handle(req(), env, deps), handle(req(), env, deps)])
  release()
  const rs = await all
  assert.equal(f.calls.length, 1)
  for (const r of rs) assert.equal(r.status, 200)
})

test('HIT responses carry their age so the app can refuse an old price for a quote', async () => {
  const f = fakeCg(() => ok())
  let t = 0
  const deps = { fetch: f, cache: createCache(), edge: null, now: () => t }
  assert.equal((await handle(req(), env, deps)).headers.get('x-teza8-age'), '0')
  t = 45_000
  const r = await handle(req(), env, deps)
  assert.equal(r.headers.get('x-teza8-age'), '45')
  assert.equal(r.headers.get('cache-control'), 'public, max-age=15')
})

test('settlement price: keyless fallback when the key is refused', async () => {
  const f = fakeCg((url, keyed) => (keyed ? [429, '{"error":"quota"}'] : [200, '{"bitcoin":{"usd":100000}}']))
  const px = await priceAt(env, { fetch: f }, 'bitcoin', 1_000, 1_060)
  assert.equal(px, 100000)
  assert.equal(f.calls.at(-1).keyed, false)
  assert.ok(f.calls.at(-1).url.startsWith('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin'))
})

test('settlement price: found once per round, failed lookups wait before retrying', async () => {
  let up = false
  const f = fakeCg((url) =>
    !up
      ? [500, 'down']
      : url.includes('/market_chart/range')
        ? [200, '{"prices":[[1000000,50],[1060000,51]]}']
        : [500, ''],
  )
  const deps = { fetch: f }
  assert.equal(await priceAt(env, deps, 'solana', 1_000, 2_000), null)
  const n = f.calls.length
  // the cron runs again a minute later: no CoinGecko call while the retry wait lasts
  assert.equal(await priceAt(env, deps, 'solana', 1_000, 2_060), null)
  assert.equal(f.calls.length, n)
  up = true
  const later = 2_000 + PRICE_RETRY_MS / 1000 + 1
  assert.equal(await priceAt(env, deps, 'solana', 1_000, later), 50)
  const m = f.calls.length
  assert.equal(await priceAt(env, deps, 'solana', 1_000, later + 60), 50)
  assert.equal(f.calls.length, m)
})

test('Ask (/ai/chat) CoinGecko tools get the same stale fallback through the proxy', async () => {
  // The assistant's cg() calls handle() internally, so a STALE 200 reaches it as a normal answer.
  let fail = false
  const f = fakeCg(() => (fail ? [429, '{}'] : [200, '{"coins":[]}']))
  let t = 0
  const deps = { fetch: f, cache: createCache(), edge: null, now: () => t }
  await handle(req('/api/v3/search/trending'), env, deps)
  fail = true
  t = 2 * 3_600_000
  const r = await handle(req('/api/v3/search/trending'), env, deps)
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('x-teza8-cache'), 'STALE')
})

test('after a failure the stale copy is served for 30 s without asking CoinGecko again', async () => {
  let fail = false
  const f = fakeCg(() => (fail ? [429, '{}'] : ok()))
  let t = 50_000_000
  const deps = { fetch: f, cache: createCache(), edge: null, now: () => t }
  await handle(req('/api/v3/simple/price?ids=litecoin&vs_currencies=usd'), env, deps)
  fail = true
  t += 120_000
  await handle(req('/api/v3/simple/price?ids=litecoin&vs_currencies=usd'), env, deps)
  const n = f.calls.length
  t += 10_000
  const r = await handle(req('/api/v3/simple/price?ids=litecoin&vs_currencies=usd'), env, deps)
  assert.equal(r.headers.get('x-teza8-cache'), 'STALE')
  assert.equal(f.calls.length, n)
  t += FAIL_COOLDOWN_MS
  fail = false
  const back = await handle(req('/api/v3/simple/price?ids=litecoin&vs_currencies=usd'), env, deps)
  assert.equal(back.headers.get('x-teza8-cache'), 'MISS')
})
