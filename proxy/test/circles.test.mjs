import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle } from '../src/core.mjs'
import { b58encode } from '../src/predict.mjs'
import { joinMessage, memoryStore } from '../src/circles.mjs'

async function wallet() {
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))
  const address = b58encode(raw)
  return {
    address,
    sign: async (msg) =>
      b58encode(new Uint8Array(await crypto.subtle.sign('Ed25519', kp.privateKey, new TextEncoder().encode(msg)))),
  }
}

function setup(nowMs = 1_765_000_000_000) {
  const deps = { circleStore: memoryStore(), now: () => nowMs }
  const call = async (method, path, body) => {
    const res = await handle(
      new Request(`https://x.dev${path}`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      }),
      {},
      deps,
    )
    return { status: res.status, body: await res.json() }
  }
  return { call, nowS: Math.floor(nowMs / 1000) }
}

const TOKEN = 'host-secret-token-1234567890'
const circleOf = (members) => ({
  id: 'fam12345',
  name: 'Family',
  amountUsd: 20,
  cadence: 'weekly',
  startDate: '2026-12-10',
  members,
  network: 'mainnet',
})

test('host publishes, added member finds it, scanner joins with a signature, everyone sees it', async () => {
  const { call, nowS } = setup()
  const a = await wallet()
  const b = await wallet()
  const c = await wallet()
  let r = await call('POST', '/circles/publish', {
    circle: circleOf([a.address, b.address]),
    token: TOKEN,
    profile: { name: 'Mr A', avatar: 4 },
    names: { [b.address]: 'Mr B' },
  })
  assert.equal(r.status, 200)
  assert.equal(r.body.host, a.address)
  assert.equal(r.body.profiles[a.address].name, 'Mr A')
  assert.equal(r.body.profiles[b.address].name, 'Mr B')

  // B was added by A: B's phone finds the Circle.
  r = await call('GET', `/circles/mine?w=${b.address}`)
  assert.equal(r.body.circles.length, 1)
  assert.deepEqual(r.body.circles[0].circle.members, [a.address, b.address])
  assert.equal(r.body.circles[0].activity.at(-1).kind, 'add')

  // C scans the QR and joins.
  const sig = await c.sign(joinMessage('fam12345', c.address, nowS))
  r = await call('POST', '/circles/join', {
    id: 'fam12345',
    address: c.address,
    name: 'Mr C',
    avatar: 7,
    ts: nowS,
    sig,
  })
  assert.equal(r.status, 200)
  assert.deepEqual(r.body.circle.members, [a.address, b.address, c.address])

  // A and B both see C.
  for (const w of [a, b]) {
    r = await call('GET', `/circles/mine?w=${w.address}`)
    const got = r.body.circles[0]
    assert.equal(got.circle.members.length, 3)
    assert.equal(got.profiles[c.address].name, 'Mr C')
    assert.equal(got.activity.at(-1).kind, 'join')
  }
})

test('join rejects a bad signature, an old timestamp and an unknown Circle', async () => {
  const { call, nowS } = setup()
  const a = await wallet()
  const c = await wallet()
  const x = await wallet()
  await call('POST', '/circles/publish', { circle: circleOf([a.address]), token: TOKEN })
  let r = await call('POST', '/circles/join', {
    id: 'fam12345',
    address: c.address,
    ts: nowS,
    sig: await x.sign(joinMessage('fam12345', c.address, nowS)),
  })
  assert.equal(r.status, 401)
  r = await call('POST', '/circles/join', {
    id: 'fam12345',
    address: c.address,
    ts: nowS - 3600,
    sig: await c.sign(joinMessage('fam12345', c.address, nowS - 3600)),
  })
  assert.equal(r.status, 400)
  r = await call('POST', '/circles/join', {
    id: 'nope12345',
    address: c.address,
    ts: nowS,
    sig: await c.sign(joinMessage('nope12345', c.address, nowS)),
  })
  assert.equal(r.status, 404)
})

test('only the host token can change a Circle; removed members lose it', async () => {
  const { call } = setup()
  const a = await wallet()
  const b = await wallet()
  await call('POST', '/circles/publish', { circle: circleOf([a.address, b.address]), token: TOKEN })
  let r = await call('POST', '/circles/publish', { circle: circleOf([b.address]), token: 'someone-else-token-123456' })
  assert.equal(r.status, 403)
  r = await call('POST', '/circles/publish', { circle: circleOf([a.address]), token: TOKEN })
  assert.equal(r.status, 200)
  r = await call('GET', `/circles/mine?w=${b.address}`)
  assert.equal(r.body.circles.length, 0)
  r = await call('GET', '/circles/get?id=fam12345')
  assert.equal(r.body.activity.at(-1).kind, 'remove')
  assert.equal(r.body.tokenHash, undefined)
})
