import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle } from '../src/core.mjs'
import { assetLinks, parseFingerprints, ANDROID_PACKAGE } from '../src/identity.mjs'
import { memoryStore, validSchedule } from '../src/circles.mjs'
import {
  b58decode,
  b58encode,
  buildPayoutMessage,
  buildRounds,
  decide,
  entryOpen,
  parsePredMemo,
  publicRound,
  USDC_MINT,
} from '../src/predict.mjs'

const FP = 'AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89'
const HEX = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789'

// ---------- identity: assetlinks + icon ----------
test('assetlinks: package and fingerprints from ANDROID_CERT_SHA256 (comma-separated, hex accepted)', async () => {
  assert.deepEqual(parseFingerprints(`${FP}, ${HEX}, junk`), [FP, FP])
  const res = await handle(new Request('https://w.dev/.well-known/assetlinks.json'), {
    ANDROID_CERT_SHA256: `${FP},${HEX}`,
  })
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type'), /application\/json/)
  const body = await res.json()
  assert.equal(body.length, 1)
  assert.equal(body[0].target.namespace, 'android_app')
  assert.equal(body[0].target.package_name, 'com.dayowin.teza8')
  assert.equal(ANDROID_PACKAGE, 'com.dayowin.teza8')
  assert.deepEqual(body[0].target.sha256_cert_fingerprints, [FP, FP])
  assert.ok(body[0].relation.includes('delegate_permission/common.handle_all_urls'))
})

test('assetlinks: an empty list (still valid JSON) when the secret is not set', async () => {
  const res = await handle(new Request('https://w.dev/.well-known/assetlinks.json'), {})
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), [])
  assert.deepEqual(assetLinks({ ANDROID_CERT_SHA256: 'nope' }), [])
})

test('icon: /icon.png is a PNG for the wallet approval sheet; health reports assetlinks', async () => {
  const res = await handle(new Request('https://w.dev/icon.png'), {})
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'image/png')
  const bytes = new Uint8Array(await res.arrayBuffer())
  assert.deepEqual([...bytes.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47])
  const h = await (await handle(new Request('https://w.dev/health'), { ANDROID_CERT_SHA256: FP })).json()
  assert.equal(h.assetLinks, true)
  // existing routes still answer
  assert.equal((await handle(new Request('https://w.dev/api/v3/not-allowed'), {})).status, 403)
})

// ---------- host-only Circle edit ----------
async function wallet() {
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])
  return b58encode(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)))
}
function setup() {
  const deps = { circleStore: memoryStore(), now: () => 1_765_000_000_000 }
  return async (path, body) => {
    const res = await handle(
      new Request(`https://x.dev${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      }),
      {},
      deps,
    )
    return { status: res.status, body: await res.json() }
  }
}
const TOKEN = 'host-secret-token-1234567890'

test('host edit: only the host token can change name, share and schedule; members see an edit entry', async () => {
  const call = setup()
  const [a, b, c] = [await wallet(), await wallet(), await wallet()]
  const circle = {
    id: 'edit1234',
    name: 'Fam',
    amountUsd: 1,
    cadence: 'weekly',
    startDate: '2026-12-01',
    members: [a, b, c],
    network: 'mainnet',
  }
  assert.equal((await call('/circles/publish', { circle, token: TOKEN, host: a })).status, 200)
  const edited = {
    ...circle,
    name: 'Family',
    amountUsd: 2,
    schedule: [
      { from: 1, amountUsd: 1, cadence: 'weekly', date: '2026-12-01' },
      { from: 3, amountUsd: 2, cadence: 'biweekly', date: '2026-12-20' },
    ],
  }
  // a member (no host token) cannot edit
  const bad = await call('/circles/publish', { circle: edited, token: 'member-guess-token-000000', host: b })
  assert.equal(bad.status, 403)
  const ok = await call('/circles/publish', { circle: edited, token: TOKEN, host: a })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.circle.name, 'Family')
  assert.equal(ok.body.circle.schedule.length, 2)
  assert.equal(ok.body.activity.at(-1).kind, 'edit')
  assert.equal(ok.body.activity.at(-1).who, a)
  const seen = await call(`/circles/get?id=edit1234`)
  assert.equal(seen.body.circle.schedule[1].from, 3)
  // remove a member who has not paid
  const removed = await call('/circles/publish', { circle: { ...edited, members: [a, b] }, token: TOKEN, host: a })
  assert.equal(removed.body.activity.at(-1).kind, 'remove')
  assert.equal(removed.body.activity.at(-1).who, c)
})

test('host edit: malformed schedules are rejected', async () => {
  assert.equal(validSchedule([{ from: 1, amountUsd: 1, cadence: 'weekly', date: '2026-12-01' }]), true)
  assert.equal(validSchedule([{ from: 2, amountUsd: 1, cadence: 'weekly', date: '2026-12-01' }]), false)
  assert.equal(
    validSchedule([
      { from: 1, amountUsd: 1, cadence: 'weekly', date: '2026-12-01' },
      { from: 1, amountUsd: 2, cadence: 'weekly', date: '2026-12-08' },
    ]),
    false,
  )
  assert.equal(validSchedule([{ from: 1, amountUsd: 0, cadence: 'weekly', date: '2026-12-01' }]), false)
  const call = setup()
  const a = await wallet()
  const r = await call('/circles/publish', {
    circle: {
      id: 'bad12345',
      name: 'X',
      amountUsd: 1,
      cadence: 'weekly',
      startDate: '2026-12-01',
      members: [a],
      network: 'mainnet',
      schedule: [{ from: 1, amountUsd: 1, cadence: 'daily', date: '2026-12-01' }],
    },
    token: TOKEN,
    host: a,
  })
  assert.equal(r.status, 400)
})

// ---------- predictions: SOL stakes, cutoff, payouts in the staked coin ----------
const ESCROW = b58encode(new Uint8Array(32).fill(7))
const ESCROW_ATA = 'EscrowAta1111111111111111111111111111111111'
const P = (n) => b58encode(new Uint8Array(32).fill(n))
const [A, B, C, L] = [P(1), P(2), P(3), P(4)]
const SRC = { [A]: P(11), [B]: P(12) }

function solStake(player, lamports, blockTime, tipLamports = 20_000) {
  return {
    blockTime,
    meta: { err: null, innerInstructions: [] },
    transaction: {
      message: {
        instructions: [
          { program: 'system', parsed: { type: 'transfer', info: { source: player, destination: ESCROW, lamports } } },
          {
            program: 'system',
            parsed: { type: 'transfer', info: { source: player, destination: ESCROW, lamports: tipLamports } },
          },
        ],
      },
    },
  }
}
function usdcStake(player, amount, blockTime) {
  return {
    blockTime,
    meta: { err: null, innerInstructions: [] },
    transaction: {
      message: {
        instructions: [
          {
            program: 'spl-token',
            parsed: {
              type: 'transferChecked',
              info: {
                source: SRC[player],
                destination: ESCROW_ATA,
                authority: player,
                mint: USDC_MINT,
                tokenAmount: { amount: String(amount) },
              },
            },
          },
        ],
      },
    },
  }
}

test('memo: k=sol marks a SOL round; no k stays USDC (older memos read the same)', () => {
  const sol = parsePredMemo('orbit:p1 new id=sol123 c=circle01 a=sol lock=1800001800 end=1800003600 g=150 k=sol')
  assert.equal(sol.coin, 'sol')
  const old = parsePredMemo('orbit:p1 new id=old123 c=circle01 a=btc lock=1800001800 end=1800003600 g=47667')
  assert.equal(old.coin, 'usdc')
  assert.equal(parsePredMemo('orbit:p1 new id=bad123 c=circle01 a=sol lock=1800001800 end=1800003600 g=1 k=doge'), null)
})

function solScenario() {
  const t0 = 1_800_000_000
  const sigs = [
    {
      signature: 'n',
      blockTime: t0,
      memo: '[90] orbit:p1 new id=sol123 c=circle01 a=sol lock=1800001800 end=1800003600 g=150 k=sol',
    },
    { signature: 'j1', blockTime: t0 + 60, memo: '[40] orbit:p1 join id=sol123 g=152' },
    { signature: 'j2', blockTime: t0 + 90, memo: '[40] orbit:p1 join id=sol123 g=160' },
    { signature: 'late', blockTime: t0 + 1801, memo: '[40] orbit:p1 join id=sol123 g=151' },
  ].reverse()
  const txs = new Map([
    ['n', solStake(A, 50_000_000, t0)],
    ['j1', solStake(B, 50_000_000, t0 + 60)],
    ['j2', solStake(C, 100_000_000, t0 + 90)],
    ['late', solStake(L, 30_000_000, t0 + 1801)],
  ])
  return { t0, sigs, txs }
}

test('SOL round: stake is the first transfer (not the fee tip); winner paid the pot in SOL', () => {
  const { t0, sigs, txs } = solScenario()
  const [r] = buildRounds(sigs, txs, ESCROW_ATA, ESCROW)
  assert.equal(r.coin, 'sol')
  assert.equal(r.entries.length, 3)
  assert.equal(r.entries[0].amountRaw, 50_000_000n)
  const pub = publicRound(r, t0 + 100)
  assert.equal(pub.coin, 'sol')
  assert.equal(pub.pot, 0.2)
  assert.equal(pub.potUsdc, 0)
  const d = decide(r, 151.9)
  assert.equal(d.kind, 'paid')
  assert.equal(d.payouts[0].player, B)
  assert.equal(d.payouts[0].amountRaw, 200_000_000n)
  assert.equal(d.payouts[0].source, B) // SOL goes back to the player's wallet
  const msg = buildPayoutMessage({
    escrow: ESCROW,
    escrowAta: ESCROW_ATA,
    payouts: [...d.payouts, ...d.refunds],
    memo: 'orbit:p1 paid id=sol123 px=151.9 w=' + B,
    blockhash: b58encode(new Uint8Array(32).fill(9)),
    coin: 'sol',
  })
  // header: 1 signer, 0 readonly signed, 2 readonly unsigned (system + memo)
  assert.deepEqual([...msg.slice(0, 3)], [1, 0, 2])
  const hex = Buffer.from(msg).toString('hex')
  // system transfer data: u32 2 + u64 200_000_000 lamports
  assert.ok(hex.includes('0200000000c2eb0b00000000'))
  assert.ok(!hex.includes(Buffer.from(b58decode(USDC_MINT)).toString('hex'))) // no token program accounts
})

test('cutoff: a stake after lock is not entered and is refunded at settlement; entries close with margin', () => {
  const { t0, sigs, txs } = solScenario()
  const [r] = buildRounds(sigs, txs, ESCROW_ATA, ESCROW)
  assert.equal(
    r.entries.some((e) => e.player === L),
    false,
  )
  assert.equal(r.late.length, 1)
  const d = decide(r, 151.9)
  assert.deepEqual(d.refunds, [{ player: L, source: L, amountRaw: 30_000_000n }])
  assert.equal(entryOpen(r, t0 + 100), true)
  assert.equal(entryOpen(r, r.lock - 3), false) // inside the 5 s margin
  assert.equal(entryOpen(r, r.lock + 1), false)
})

test('USDC round still pays USDC with transferChecked (backward compatible)', () => {
  const t0 = 1_800_000_000
  const sigs = [
    {
      signature: 'n',
      blockTime: t0,
      memo: '[80] orbit:p1 new id=usd123 c=circle01 a=btc lock=1800001800 end=1800003600 g=47667',
    },
    { signature: 'j', blockTime: t0 + 10, memo: '[40] orbit:p1 join id=usd123 g=47900' },
  ].reverse()
  const txs = new Map([
    ['n', usdcStake(A, 5_000_000, t0)],
    ['j', usdcStake(B, 5_000_000, t0 + 10)],
  ])
  const [r] = buildRounds(sigs, txs, ESCROW_ATA, ESCROW)
  assert.equal(r.coin, 'usdc')
  const d = decide(r, 47700)
  assert.equal(d.payouts[0].player, A)
  assert.equal(d.payouts[0].amountRaw, 10_000_000n)
  assert.equal(publicRound(r, t0).potUsdc, 10)
  const msg = buildPayoutMessage({
    escrow: ESCROW,
    escrowAta: ESCROW_ATA,
    payouts: d.payouts,
    memo: 'm',
    blockhash: b58encode(new Uint8Array(32).fill(9)),
  })
  assert.ok(
    Buffer.from(msg)
      .toString('hex')
      .includes(Buffer.from(b58decode(USDC_MINT)).toString('hex')),
  )
})

test('pred endpoints: /pred/round answers 503 without an escrow, config lists SOL first', async () => {
  assert.equal((await handle(new Request('https://p/pred/round?id=abc123'), {})).status, 503)
  const cfg = await (await handle(new Request('https://p/pred/config'), {})).json()
  assert.equal(cfg.defaultCoin, 'sol')
  assert.equal(cfg.coins.sol.decimals, 9)
})
