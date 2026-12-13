import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cadenceDays,
  handleCircles,
  HIDE_LIMIT,
  hideMessage,
  memoryStore,
  mine,
  validateCircle,
  validSchedule,
} from '../src/circles.mjs'
import { cadenceFromArgs, cadencePer, toAppAction } from '../src/ai.mjs'
import { cadenceText, inviteSummary } from '../src/join.mjs'
import { b58encode } from '../src/predict.mjs'

const now = 1_800_000_000_000
const ts = Math.floor(now / 1000)

async function keypair() {
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))
  return {
    address: b58encode(raw),
    sign: async (msg) =>
      b58encode(new Uint8Array(await crypto.subtle.sign('Ed25519', kp.privateKey, new TextEncoder().encode(msg)))),
  }
}

function setup() {
  const store = memoryStore()
  const post = (path, body, at = now) =>
    handleCircles(new Request(`https://x${path}`, { method: 'POST', body: JSON.stringify(body) }), store, at)
  return { store, post }
}

const circleFor = (addr, over = {}) => ({
  id: 'fam00001',
  name: 'Family',
  amountUsd: 1,
  cadence: 'weekly',
  startDate: '2026-12-20',
  members: [addr],
  ...over,
})

// ---------- delete without a wallet signature ----------

test('hide: an unsigned hide from a member records the tombstone', async () => {
  const { store, post } = setup()
  const host = await keypair()
  assert.equal((await post('/circles/publish', { circle: circleFor(host.address), token: 'x'.repeat(32) })).status, 200)
  const r = await post('/circles/hide', { id: 'fam00001', address: host.address, ts })
  assert.equal(r.status, 200)
  assert.deepEqual(r.body.hidden, ['fam00001'])
  const after = await mine(store, host.address)
  assert.equal(after.body.circles.length, 0)
  assert.deepEqual(after.body.hidden, ['fam00001'])
})

test('hide: unsigned is refused for a wallet that is not in the Circle, or an unknown Circle', async () => {
  const { post } = setup()
  const host = await keypair()
  const other = await keypair()
  await post('/circles/publish', { circle: circleFor(host.address), token: 'x'.repeat(32) })
  assert.equal((await post('/circles/hide', { id: 'fam00001', address: other.address, ts })).status, 404)
  assert.equal((await post('/circles/hide', { id: 'nope0001', address: host.address, ts })).status, 404)
  assert.equal((await post('/circles/hide', { id: 'BAD', address: host.address, ts })).status, 400)
  assert.equal((await post('/circles/hide', { id: 'fam00001', address: 'x', ts })).status, 400)
  assert.equal((await post('/circles/hide', { id: 'fam00001', address: host.address, ts: ts - 3600 })).status, 400)
})

test('hide: unsigned hides are rate limited per wallet, and the limit resets after an hour', async () => {
  const { post } = setup()
  const host = await keypair()
  await post('/circles/publish', { circle: circleFor(host.address), token: 'x'.repeat(32) })
  for (let i = 0; i < HIDE_LIMIT; i++)
    assert.equal((await post('/circles/hide', { id: 'fam00001', address: host.address, ts })).status, 200)
  assert.equal((await post('/circles/hide', { id: 'fam00001', address: host.address, ts })).status, 429)
  const later = now + 61 * 60 * 1000
  const r = await post('/circles/hide', { id: 'fam00001', address: host.address, ts: Math.floor(later / 1000) }, later)
  assert.equal(r.status, 200)
})

test('hide: a signature from an older app still works, and a wrong one is still refused', async () => {
  const { post } = setup()
  const host = await keypair()
  await post('/circles/publish', { circle: circleFor(host.address), token: 'x'.repeat(32) })
  assert.equal((await post('/circles/hide', { id: 'fam00001', address: host.address, ts, sig: '1111' })).status, 401)
  const sig = await host.sign(hideMessage('fam00001', host.address, ts))
  assert.equal((await post('/circles/hide', { id: 'fam00001', address: host.address, ts, sig })).status, 200)
})

// ---------- custom cadence ----------

test('cadenceDays: weekly, biweekly and d1..d365 only', () => {
  assert.equal(cadenceDays('weekly'), 7)
  assert.equal(cadenceDays('biweekly'), 14)
  assert.equal(cadenceDays('d1'), 1)
  assert.equal(cadenceDays('d3'), 3)
  assert.equal(cadenceDays('d365'), 365)
  for (const bad of ['d0', 'd366', 'd03', 'd', 'monthly', 'd1.5', 3, null, 'D3']) assert.equal(cadenceDays(bad), null)
})

test('validateCircle and validSchedule accept custom days and still reject junk', () => {
  const addr = '11111111111111111111111111111111'
  assert.equal(validateCircle(circleFor(addr, { cadence: 'd3' })), null)
  assert.equal(validateCircle(circleFor(addr, { cadence: 'd30' })), null)
  assert.equal(validateCircle(circleFor(addr, { cadence: 'd400' })), 'bad cadence')
  assert.equal(validateCircle(circleFor(addr, { cadence: 'monthly' })), 'bad cadence')
  assert.equal(validateCircle(circleFor(addr)), null)
  assert.equal(
    validSchedule([
      { from: 1, amountUsd: 1, cadence: 'weekly', date: '2026-12-01' },
      { from: 3, amountUsd: 2, cadence: 'd3', date: '2026-12-20' },
    ]),
    true,
  )
  assert.equal(validSchedule([{ from: 1, amountUsd: 1, cadence: 'd0', date: '2026-12-01' }]), false)
})

test('publish keeps a custom cadence, and mine returns it', async () => {
  const { store, post } = setup()
  const host = await keypair()
  const r = await post('/circles/publish', {
    circle: circleFor(host.address, { cadence: 'd3' }),
    token: 'x'.repeat(32),
  })
  assert.equal(r.status, 200)
  assert.equal(r.body.circle.cadence, 'd3')
  assert.equal((await mine(store, host.address)).body.circles[0].circle.cadence, 'd3')
})

test('Ask create_circle: custom days from everyDays or words', () => {
  assert.equal(cadenceFromArgs('custom', 3), 'd3')
  assert.equal(cadenceFromArgs('custom', '30'), 'd30')
  assert.equal(cadenceFromArgs('custom', 7), 'weekly')
  assert.equal(cadenceFromArgs('custom', 14), 'biweekly')
  assert.equal(cadenceFromArgs('every 10 days'), 'd10')
  assert.equal(cadenceFromArgs('daily'), 'd1')
  assert.equal(cadenceFromArgs('monthly'), 'd30')
  assert.equal(cadenceFromArgs('biweekly'), 'biweekly')
  assert.equal(cadenceFromArgs('weekly'), 'weekly')
  assert.equal(cadenceFromArgs(undefined), 'weekly')
  assert.equal(cadenceFromArgs('custom', 999), 'weekly')
  const a = toAppAction({
    name: 'create_circle',
    args: { name: 'Gym', amountUsd: 5, frequency: 'custom', everyDays: 3 },
  })
  assert.deepEqual(a, { type: 'create_circle', name: 'Gym', amountUsd: 5, cadence: 'd3' })
  assert.equal(cadencePer('d3'), 'every 3 days')
  assert.equal(cadencePer('d1'), 'a day')
  assert.equal(cadencePer('weekly'), 'a week')
  assert.equal(cadencePer('biweekly'), 'every 2 weeks')
})

test('join page shows a custom cadence in words', () => {
  assert.equal(cadenceText('d3'), 'every 3 days')
  assert.equal(cadenceText('d1'), 'daily')
  assert.equal(cadenceText('weekly'), 'weekly')
  assert.equal(cadenceText('biweekly'), 'every 2 weeks')
  assert.equal(cadenceText('<b>'), '')
  const d = Buffer.from(JSON.stringify({ i: 'x1', n: 'Gym', u: 5, c: 'd30', s: '2026-12-10', p: ['A'] }))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
  assert.equal(inviteSummary(d).cadence, 'every 30 days')
})
