import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildRounds,
  DURATIONS_S,
  entryOpen,
  openRoundOf,
  parsePredMemo,
  publicRound,
  resultOf,
  USDC_MINT,
} from '../src/predict.mjs'
import { handleCircles, hideMessage, memoryStore, mine } from '../src/circles.mjs'
import { APP_ACTIONS, chatTurn, systemPrompt, toAppAction, TOOLS } from '../src/ai.mjs'

const ESCROW_ATA = 'EscrowAta1111111111111111111111111111111111'
const A = 'PlayerA111111111111111111111111111111111111'
const B = 'PlayerB111111111111111111111111111111111111'
const C = 'PlayerC111111111111111111111111111111111111'

function stakeTx(player, amount, blockTime) {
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
                source: `src-${player}`,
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

const t0 = 1_800_000_000
const newMemo = (id, at, dur, g, c = 'circle01', a = 'btc') =>
  `[80] orbit:p1 new id=${id} c=${c} a=${a} lock=${at + Math.floor(dur / 2)} end=${at + dur} g=${g}`

/** Three players each "start" a BTC round in the same Circle within a minute (the phone test). */
function threeStarts(extra = []) {
  const rows = [
    { signature: 's1', blockTime: t0, memo: newMemo('round001', t0, 900, 90000) },
    { signature: 's2', blockTime: t0 + 20, memo: newMemo('round002', t0 + 20, 900, 91000) },
    { signature: 's3', blockTime: t0 + 40, memo: newMemo('round003', t0 + 40, 900, 92000) },
    ...extra,
  ]
  const txs = new Map([
    ['s1', stakeTx(A, 1_000_000, t0)],
    ['s2', stakeTx(B, 1_000_000, t0 + 20)],
    ['s3', stakeTx(C, 1_000_000, t0 + 40)],
  ])
  return { sigs: [...rows].reverse(), txs }
}

test('5 minute rounds: memo parses, entries close at 2.5 min', () => {
  assert.ok(DURATIONS_S.includes(300))
  const m = parsePredMemo(`orbit:p1 new id=five0001 c=circle01 a=sol lock=${t0 + 150} end=${t0 + 300} g=190 k=sol`)
  assert.equal(m.kind, 'new')
  assert.equal(m.end - m.lock, 150)
  const r = { lock: t0 + 150, settled: null }
  assert.equal(entryOpen(r, t0 + 100), true)
  assert.equal(entryOpen(r, t0 + 146), false)
})

test('a second "new" in a Circle with an open round joins that round', () => {
  const { sigs, txs } = threeStarts()
  const rounds = buildRounds(sigs, txs, ESCROW_ATA)
  assert.equal(rounds.length, 1)
  assert.equal(rounds[0].id, 'round001')
  assert.deepEqual(
    rounds[0].entries.map((e) => e.player),
    [A, B, C],
  )
  const pub = publicRound(rounds[0], t0 + 100)
  assert.equal(pub.pot, 3)
  assert.equal(pub.entries.length, 3)
})

test('different asset or coin, or after the cutoff, stays a separate round', () => {
  const rows = [
    { signature: 's1', blockTime: t0, memo: newMemo('round001', t0, 300, 90000) },
    { signature: 's2', blockTime: t0 + 20, memo: newMemo('round002', t0 + 20, 300, 190, 'circle01', 'sol') },
    { signature: 's3', blockTime: t0 + 200, memo: newMemo('round003', t0 + 200, 300, 92000) },
  ]
  const txs = new Map([
    ['s1', stakeTx(A, 1_000_000, t0)],
    ['s2', stakeTx(B, 1_000_000, t0 + 20)],
    ['s3', stakeTx(C, 1_000_000, t0 + 200)],
  ])
  const rounds = buildRounds([...rows].reverse(), txs, ESCROW_ATA)
  assert.equal(rounds.length, 3)
})

test('joins written to a merged id follow it into the open round', () => {
  const { sigs, txs } = threeStarts()
  const join = { signature: 's4', blockTime: t0 + 60, memo: '[40] orbit:p1 join id=round002 g=93000' }
  txs.set('s4', stakeTx('PlayerD111111111111111111111111111111111111', 1_000_000, t0 + 60))
  const rounds = buildRounds([join, ...sigs], txs, ESCROW_ATA)
  assert.equal(rounds.length, 1)
  assert.equal(rounds[0].entries.length, 4)
})

test('old Worker settled each round alone (no m=1): history un-merges exactly as paid', () => {
  const settle = [
    { signature: 'r1', blockTime: t0 + 1000, memo: '[30] orbit:p1 refund id=round001' },
    { signature: 'r2', blockTime: t0 + 1001, memo: '[30] orbit:p1 refund id=round002' },
    { signature: 'r3', blockTime: t0 + 1002, memo: '[30] orbit:p1 refund id=round003' },
  ]
  const { sigs, txs } = threeStarts(settle)
  const rounds = buildRounds(sigs, txs, ESCROW_ATA)
  assert.equal(rounds.length, 3)
  for (const r of rounds) {
    assert.equal(r.entries.length, 1)
    assert.equal(r.settled.kind, 'refund')
    assert.equal(resultOf(r).reason, 'solo')
  }
})

test('merge-aware payout (m=1) keeps one pot; result names winner, guess, price, amount', () => {
  const settle = [
    {
      signature: 'p1',
      blockTime: t0 + 1000,
      memo: `[60] orbit:p1 paid id=round001 px=91900 w=${C} m=1`,
    },
  ]
  const { sigs, txs } = threeStarts(settle)
  const rounds = buildRounds(sigs, txs, ESCROW_ATA)
  assert.equal(rounds.length, 1)
  const res = resultOf(rounds[0])
  assert.equal(res.kind, 'paid')
  assert.equal(res.priceUsd, 91900)
  assert.equal(res.winners[0].player, C)
  assert.equal(res.winners[0].guess, 92000)
  assert.equal(res.winners[0].amount, 3)
  assert.equal(res.signature, 'p1')
})

test('tie splits the pot in the result', () => {
  const settle = [
    { signature: 'p1', blockTime: t0 + 1000, memo: `[60] orbit:p1 paid id=round001 px=1 w=${A},${B} m=1` },
  ]
  const { sigs, txs } = threeStarts(settle)
  const res = resultOf(buildRounds(sigs, txs, ESCROW_ATA)[0])
  assert.equal(res.reason, 'tie')
  assert.equal(res.winners.length, 2)
  assert.equal(res.winners[0].amount + res.winners[1].amount, 3)
})

test('openRoundOf finds the open round, none after the cutoff', () => {
  const { sigs, txs } = threeStarts()
  const rounds = buildRounds(sigs, txs, ESCROW_ATA)
  assert.equal(openRoundOf(rounds, 'circle01', t0 + 100)?.id, 'round001')
  assert.equal(openRoundOf(rounds, 'circle01', t0 + 900), null)
  assert.equal(openRoundOf(rounds, 'other001', t0 + 100), null)
})

// ---------- Circle hide (delete sticks across reinstalls) ----------

async function keypair() {
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))
  const { b58encode } = await import('../src/predict.mjs')
  return {
    address: b58encode(raw),
    sign: async (msg) =>
      b58encode(new Uint8Array(await crypto.subtle.sign('Ed25519', kp.privateKey, new TextEncoder().encode(msg)))),
  }
}

test('hide: a signed hide removes the Circle from /circles/mine until the wallet joins again', async () => {
  const store = memoryStore()
  const host = await keypair()
  const now = 1_800_000_000_000
  const circle = {
    id: 'fam00001',
    name: 'Family',
    amountUsd: 0.1,
    cadence: 'weekly',
    startDate: '2026-12-20',
    members: [host.address],
  }
  const post = (path, body) =>
    handleCircles(new Request(`https://x${path}`, { method: 'POST', body: JSON.stringify(body) }), store, now)
  assert.equal((await post('/circles/publish', { circle, token: 'x'.repeat(32) })).status, 200)
  assert.equal((await mine(store, host.address)).body.circles.length, 1)
  const ts = Math.floor(now / 1000)
  const bad = await post('/circles/hide', { id: circle.id, address: host.address, ts, sig: '1111' })
  assert.equal(bad.status, 401)
  const sig = await host.sign(hideMessage(circle.id, host.address, ts))
  const ok = await post('/circles/hide', { id: circle.id, address: host.address, ts, sig })
  assert.equal(ok.status, 200)
  const after = await mine(store, host.address)
  assert.equal(after.body.circles.length, 0)
  assert.deepEqual(after.body.hidden, [circle.id])
  // Joining on purpose clears it.
  const { joinMessage } = await import('../src/circles.mjs')
  const jsig = await host.sign(joinMessage(circle.id, host.address, ts))
  assert.equal((await post('/circles/join', { id: circle.id, address: host.address, ts, sig: jsig })).status, 200)
  assert.equal((await mine(store, host.address)).body.circles.length, 1)
})

// ---------- Ask actions ----------

test('ask: new app actions validate their arguments', () => {
  for (const n of ['navigate', 'create_circle', 'move_to_teza8', 'start_prediction', 'join_prediction'])
    assert.ok(APP_ACTIONS.includes(n) && TOOLS.some((t) => t.name === n), n)
  assert.deepEqual(toAppAction({ name: 'navigate', args: { screen: 'wallet' } }), {
    type: 'navigate',
    screen: 'wallet',
  })
  assert.equal(toAppAction({ name: 'navigate', args: { screen: 'nowhere' } }), null)
  assert.deepEqual(
    toAppAction({ name: 'create_circle', args: { name: 'Family', amountUsd: 20, frequency: 'weekly' } }),
    {
      type: 'create_circle',
      name: 'Family',
      amountUsd: 20,
      cadence: 'weekly',
    },
  )
  assert.equal(toAppAction({ name: 'create_circle', args: { name: '', amountUsd: 20 } }), null)
  assert.deepEqual(toAppAction({ name: 'move_to_teza8', args: { amount: 0.5, token: 'sol' } }), {
    type: 'move_to_teza8',
    amount: 0.5,
    token: 'SOL',
  })
  assert.equal(toAppAction({ name: 'move_to_teza8', args: { amount: 1, token: 'BONK' } }), null)
  assert.deepEqual(toAppAction({ name: 'start_prediction', args: { asset: 'btc', duration: '5m', circle: 'Fam' } }), {
    type: 'start_prediction',
    asset: 'btc',
    duration: '5m',
    circle: 'Fam',
  })
  assert.deepEqual(toAppAction({ name: 'join_prediction', args: {} }), { type: 'join_prediction' })
})

test('ask: prompt is warm, answers anything, and a tool call comes back as an action', async () => {
  const p = systemPrompt('{}')
  assert.match(p, /any question/i)
  const calls = []
  const ai = {
    run: async (_m, req) => {
      calls.push(req)
      return { tool_calls: [{ name: 'navigate', arguments: { screen: 'circles' } }], response: '' }
    },
  }
  const out = await chatTurn({
    ai,
    cg: async () => ({}),
    messages: [{ role: 'user', content: 'open my circles' }],
    contextJson: '{}',
  })
  assert.deepEqual(out.action, { type: 'navigate', screen: 'circles' })
  assert.ok(out.reply.length > 0)
  assert.ok(calls[0].temperature >= 0.5)
})

// ---------- HTTP: /pred/round?c= and /pred/open ----------

async function escrowSecret() {
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey)
  const dec = (s) => Uint8Array.from(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'))
  return JSON.stringify([...dec(jwk.d), ...dec(jwk.x)])
}

test('http: /pred/round?c= refuses a second round, /pred/open lists open rounds', async () => {
  const { handle } = await import('../src/core.mjs')
  const { ataAddress, signer } = await import('../src/predict.mjs')
  const secret = await escrowSecret()
  const escrow = (await signer(secret)).address
  const ata = await ataAddress(escrow)
  const { sigs, txs } = threeStarts()
  // Re-point the stakes at this escrow's real token account.
  for (const tx of txs.values()) tx.transaction.message.instructions[0].parsed.info.destination = ata
  const fetchMock = async (_url, init) => {
    const body = JSON.parse(init.body)
    if (body.method === 'getSignaturesForAddress') return Response.json({ result: sigs })
    if (body.method === 'getTransaction') return Response.json({ result: txs.get(body.params[0]) ?? null })
    return Response.json({ result: null })
  }
  const deps = { fetch: fetchMock, now: () => (t0 + 100) * 1000 }
  const env = { PRED_ESCROW_SECRET: secret }
  const start = await handle(new Request('https://p/pred/round?c=circle01'), env, deps)
  assert.equal(start.status, 409)
  const sb = await start.json()
  assert.equal(sb.canStart, false)
  assert.equal(sb.openRound.id, 'round001')
  assert.equal(sb.openRound.entries.length, 3)
  const free = await handle(new Request('https://p/pred/round?c=circle99'), env, deps)
  assert.equal(free.status, 200)
  assert.equal((await free.json()).canStart, true)
  const open = await (await handle(new Request('https://p/pred/open?c=circle01,circle99'), env, deps)).json()
  assert.deepEqual(
    open.rounds.map((r) => r.id),
    ['round001'],
  )
  assert.equal((await handle(new Request('https://p/pred/open?c=BAD!'), env, deps)).status, 400)
})
