import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCache, handle, ttlFor, upstreamFor, validateRequest } from '../src/core.mjs'

function fakeFetch(status = 200, body = '{"solana":{"usd":200}}') {
  const calls = []
  const fn = async (url, init) => {
    calls.push({ url, headers: init.headers })
    return new Response(body, { status, headers: { 'content-type': 'application/json' } })
  }
  fn.calls = calls
  return fn
}
const req = (path) => new Request(`https://proxy.test${path}`)

test('demo plan uses api.coingecko.com with demo header', () => {
  const u = upstreamFor({ COINGECKO_API_KEY: 'k', COINGECKO_PLAN: 'demo' })
  assert.equal(u.base, 'https://api.coingecko.com/api/v3')
  assert.deepEqual(u.headers, { 'x-cg-demo-api-key': 'k' })
})

test('pro plan uses pro-api with pro header', () => {
  const u = upstreamFor({ COINGECKO_API_KEY: 'k', COINGECKO_PLAN: 'PRO' })
  assert.equal(u.base, 'https://pro-api.coingecko.com/api/v3')
  assert.deepEqual(u.headers, { 'x-cg-pro-api-key': 'k' })
})

test('no key sends no auth header', () => {
  assert.deepEqual(upstreamFor({}).headers, {})
})

test('allowlist rejects unknown endpoints and params', () => {
  assert.equal(validateRequest('/api/v3/coins/list', new URLSearchParams()).status, 403)
  assert.equal(validateRequest('/other', new URLSearchParams()).status, 404)
  assert.equal(
    validateRequest('/api/v3/simple/price', new URLSearchParams('ids=solana&vs_currencies=usd&x_cg_demo_api_key=steal'))
      .status,
    400,
  )
  assert.equal(validateRequest('/api/v3/simple/price', new URLSearchParams('ids=solana')).status, 400)
  const many = Array.from({ length: 51 }, (_, i) => `c${i}`).join(',')
  assert.equal(
    validateRequest('/api/v3/simple/price', new URLSearchParams(`ids=${many}&vs_currencies=usd`)).status,
    400,
  )
  assert.equal(validateRequest('/api/v3/onchain/networks/solana/tokens/../../x', new URLSearchParams()).status, 403)
})

test('allowlist accepts the endpoints Teza8 uses', () => {
  for (const p of [
    '/api/v3/ping',
    '/api/v3/simple/price?ids=solana,seeker&vs_currencies=usd',
    '/api/v3/simple/token_price/solana?contract_addresses=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&vs_currencies=usd',
    '/api/v3/search?query=bonk',
    '/api/v3/coins/markets?vs_currency=usd&ids=solana',
    '/api/v3/coins/seeker/market_chart?vs_currency=usd&days=7',
    '/api/v3/onchain/simple/networks/solana/token_price/SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3',
    '/api/v3/onchain/networks/solana/tokens/SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3',
  ]) {
    const u = new URL('https://x' + p)
    assert.equal(validateRequest(u.pathname, u.searchParams).ok, true, p)
  }
})

test('forwards with key header and caches 200s', async () => {
  const f = fakeFetch()
  const cache = createCache()
  const env = { COINGECKO_API_KEY: 'secret', COINGECKO_PLAN: 'demo' }
  const r1 = await handle(req('/api/v3/simple/price?vs_currencies=usd&ids=solana'), env, { fetch: f, cache })
  assert.equal(r1.status, 200)
  assert.equal(r1.headers.get('x-teza8-cache'), 'MISS')
  assert.equal(f.calls[0].url, 'https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd')
  assert.equal(f.calls[0].headers['x-cg-demo-api-key'], 'secret')
  const r2 = await handle(req('/api/v3/simple/price?ids=solana&vs_currencies=usd'), env, { fetch: f, cache })
  assert.equal(r2.headers.get('x-teza8-cache'), 'HIT')
  assert.equal(f.calls.length, 1)
  assert.deepEqual(await r2.json(), { solana: { usd: 200 } })
  assert.equal(r2.headers.get('access-control-allow-origin'), '*')
})

test('cache expires after ttl', async () => {
  const f = fakeFetch()
  const cache = createCache()
  let t = 0
  const deps = { fetch: f, cache, now: () => t }
  await handle(req('/api/v3/ping'), {}, deps)
  t = 31_000
  await handle(req('/api/v3/ping'), {}, deps)
  assert.equal(f.calls.length, 2)
})

test('never leaks the key in responses', async () => {
  const r = await handle(
    req('/api/v3/simple/price?ids=solana&vs_currencies=usd'),
    { COINGECKO_API_KEY: 'topsecret' },
    { fetch: fakeFetch(), cache: createCache() },
  )
  const text = (await r.text()) + JSON.stringify(Object.fromEntries(r.headers))
  assert.equal(text.includes('topsecret'), false)
})

test('maps upstream auth and rate-limit errors', async () => {
  const r401 = await handle(req('/api/v3/ping'), {}, { fetch: fakeFetch(401, '{}'), cache: createCache() })
  assert.equal(r401.status, 502)
  const r429 = await handle(req('/api/v3/ping'), {}, { fetch: fakeFetch(429, '{}'), cache: createCache() })
  assert.equal(r429.status, 429)
  const down = await handle(
    req('/api/v3/ping'),
    {},
    {
      fetch: async () => {
        throw new Error('x')
      },
      cache: createCache(),
    },
  )
  assert.equal(down.status, 502)
})

test('health, OPTIONS and method checks', async () => {
  assert.equal((await handle(req('/health'), {})).status, 200)
  assert.equal((await handle(new Request('https://p/api/v3/ping', { method: 'OPTIONS' }), {})).status, 204)
  assert.equal((await handle(new Request('https://p/api/v3/ping', { method: 'POST' }), {})).status, 405)
})

test('cache evicts oldest beyond max entries', () => {
  const c = createCache(2)
  c.set('a', { body: '1' }, 60)
  c.set('b', { body: '2' }, 60)
  c.set('c', { body: '3' }, 60)
  assert.equal(c.get('a'), null)
  assert.equal(c.size(), 2)
})

test('allowlist accepts the exact calls the multi-token pay flow makes', () => {
  for (const p of [
    // quote at pay time + pot live value
    '/api/v3/simple/price?ids=usd-coin,tether,solana,coinbase-wrapped-btc,ethereum-wormhole,seeker&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true&precision=full',
    // Prices watch view (BTC, ETH, LTC + payable tokens) with 7-day sparklines
    '/api/v3/coins/markets?vs_currency=usd&ids=bitcoin,ethereum,litecoin,solana,seeker,usd-coin,tether&sparkline=true&price_change_percentage=24h',
    // Wallet 7-day sparkline per held token
    '/api/v3/coins/coinbase-wrapped-btc/market_chart?vs_currency=usd&days=7',
    // price-history cross-check of each contribution's quoted price
    '/api/v3/coins/ethereum-wormhole/market_chart?vs_currency=usd&days=30',
  ]) {
    const u = new URL('https://x' + p)
    assert.equal(validateRequest(u.pathname, u.searchParams).ok, true, p)
  }
})

test('Demo TTLs follow how often CoinGecko refreshes each value', () => {
  // simple/price refreshes about every 60 s on the public/Demo API; quotes read x-teza8-age instead
  assert.equal(ttlFor('/simple/price'), 60)
  assert.equal(ttlFor('/coins/solana/market_chart'), 300)
  assert.equal(ttlFor('/coins/solana/market_chart', new URLSearchParams('days=1')), 300)
  assert.equal(ttlFor('/coins/solana/market_chart', new URLSearchParams('days=7')), 1800)
  assert.equal(ttlFor('/coins/solana/market_chart', new URLSearchParams('days=30')), 3600)
  assert.equal(ttlFor('/coins/solana/market_chart', new URLSearchParams('days=365')), 21600)
  assert.equal(ttlFor('/coins/list'), null)
})

test('simple/price cache entry expires after 60 s', async () => {
  const f = fakeFetch()
  const cache = createCache()
  let t = 0
  const deps = { fetch: f, cache, now: () => t }
  const path = '/api/v3/simple/price?ids=solana&vs_currencies=usd'
  await handle(req(path), {}, deps)
  t = 59_000
  await handle(req(path), {}, deps)
  assert.equal(f.calls.length, 1)
  t = 61_000
  await handle(req(path), {}, deps)
  assert.equal(f.calls.length, 2)
})

test('allowlist accepts the CoinGecko discovery, alert and token-scan calls', () => {
  const SKR = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3'
  for (const p of [
    '/api/v3/search/trending',
    '/api/v3/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=100&page=1&price_change_percentage=24h',
    `/api/v3/onchain/networks/solana/tokens/${SKR}?include=top_pools`,
    `/api/v3/onchain/networks/solana/tokens/${SKR}/pools?page=1`,
    `/api/v3/onchain/networks/solana/tokens/${SKR}/info`,
    '/api/v3/onchain/networks/solana/trending_pools?include=base_token&page=1&duration=24h',
    `/api/v3/onchain/simple/networks/solana/token_price/${SKR}?include_24hr_price_change=true`,
    `/api/v3/simple/token_price/solana?contract_addresses=${SKR}&vs_currencies=usd&include_24hr_change=true`,
  ]) {
    const u = new URL('https://x' + p)
    assert.equal(validateRequest(u.pathname, u.searchParams).ok, true, p)
  }
  assert.equal(
    validateRequest(`/api/v3/onchain/networks/solana/tokens/${SKR}/holders`, new URLSearchParams()).status,
    403,
  )
  assert.equal(validateRequest('/api/v3/onchain/networks/eth/trending_pools', new URLSearchParams()).status, 403)
  assert.equal(ttlFor(`/onchain/networks/solana/tokens/${SKR}/info`), 3600)
})

test('simple/price caches 10 s on a paid plan (markets strip ticks every 10 s) and 60 s on Demo', async () => {
  for (const [plan, ttl] of [
    ['pro', 10],
    ['demo', 60],
  ]) {
    const f = async () =>
      new Response('{"bitcoin":{"usd":1}}', { status: 200, headers: { 'content-type': 'application/json' } })
    const r = await handle(
      new Request('https://p/api/v3/simple/price?ids=bitcoin&vs_currencies=usd'),
      { COINGECKO_PLAN: plan, COINGECKO_API_KEY: 'k' },
      { fetch: f, cache: createCache() },
    )
    assert.equal(r.headers.get('cache-control'), `public, max-age=${ttl}`)
  }
})

test('memecoins: /coins/markets with category=meme-token and order=volume_desc is allowed', () => {
  const v = validateRequest(
    '/api/v3/coins/markets',
    new URLSearchParams({
      vs_currency: 'usd',
      category: 'meme-token',
      order: 'volume_desc',
      per_page: '20',
      page: '1',
    }),
  )
  assert.equal(v.ok, true)
})
