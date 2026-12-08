import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  b58decode,
  b58encode,
  buildRounds,
  decide,
  memosOf,
  parsePredMemo,
  publicRound,
  USDC_MINT,
} from '../src/predict.mjs'
import { handle } from '../src/core.mjs'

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

test('base58 round trip', () => {
  const bytes = Uint8Array.from([0, 0, 1, 2, 250, 9])
  assert.deepEqual(b58decode(b58encode(bytes)), bytes)
})

test('memos: parse new / join / paid and reject junk', () => {
  assert.deepEqual(memosOf('[60] orbit:p1 join id=abc123 g=47667; [5] hello'), [
    'orbit:p1 join id=abc123 g=47667',
    'hello',
  ])
  const n = parsePredMemo('orbit:p1 new id=abc123 c=circle01 a=btc lock=1800000000 end=1800003600 g=47667.5')
  assert.equal(n.kind, 'new')
  assert.equal(n.asset, 'btc')
  assert.equal(n.guess, 47667.5)
  assert.equal(parsePredMemo('orbit:p1 new id=abc123 c=circle01 a=eth lock=1800000000 end=1800003600 g=1'), null)
  assert.equal(parsePredMemo('orbit:p1 join id=abc123 g=-5'), null)
  assert.equal(parsePredMemo('orbit:p1 paid id=abc123 px=47749 w=a,b').winners.length, 2)
})

function scenario() {
  const t0 = 1_800_000_000
  const sigs = [
    {
      signature: 's1',
      blockTime: t0,
      memo: '[80] orbit:p1 new id=abc123 c=circle01 a=btc lock=1800001800 end=1800003600 g=47667',
    },
    { signature: 's2', blockTime: t0 + 60, memo: '[40] orbit:p1 join id=abc123 g=47455' },
    { signature: 's3', blockTime: t0 + 120, memo: '[40] orbit:p1 join id=abc123 g=47900' },
    { signature: 's4', blockTime: t0 + 2000, memo: '[40] orbit:p1 join id=abc123 g=47749' }, // after lock
    { signature: 's5', blockTime: t0 + 130, memo: '[40] orbit:p1 join id=abc123 g=1' }, // A again: ignored
  ].reverse()
  const txs = new Map([
    ['s1', stakeTx(A, 5_000_000, t0)],
    ['s2', stakeTx(B, 5_000_000, t0 + 60)],
    ['s3', stakeTx(C, 2_000_000, t0 + 120)],
    ['s4', stakeTx('Late', 5_000_000, t0 + 2000)],
    ['s5', stakeTx(A, 5_000_000, t0 + 130)],
  ])
  return { t0, sigs, txs }
}

test('rounds: entries before lock only, one per wallet, closest guess wins the whole pot', () => {
  const { t0, sigs, txs } = scenario()
  const [r] = buildRounds(sigs, txs, ESCROW_ATA)
  assert.equal(r.entries.length, 3)
  const d = decide(r, 47749)
  assert.equal(d.kind, 'paid')
  assert.equal(d.payouts.length, 1)
  assert.equal(d.payouts[0].player, A) // 47667 is 82 away; 47900 is 151 away
  assert.equal(d.payouts[0].amountRaw, 12_000_000n)
  assert.equal(d.payouts[0].source, `src-${A}`)
  assert.equal(publicRound(r, t0 + 100).status, 'open')
  assert.equal(publicRound(r, t0 + 2000).status, 'locked')
  assert.equal(publicRound(r, t0 + 4000).status, 'settling')
})

test('rounds: ties split the pot; one player gets a refund; paid memo marks it settled', () => {
  const { sigs, txs } = scenario()
  const [r] = buildRounds(sigs, txs, ESCROW_ATA)
  const tie = decide({ entries: [r.entries[0], { ...r.entries[1], guess: 47831 }] }, 47749)
  assert.equal(tie.payouts.length, 2)
  assert.equal(tie.payouts[0].amountRaw + tie.payouts[1].amountRaw, 10_000_000n)
  const solo = decide({ entries: [r.entries[0]] }, 1)
  assert.equal(solo.kind, 'refund')
  const settled = buildRounds(
    [{ signature: 'p', blockTime: 1, memo: '[9] orbit:p1 paid id=abc123 px=47749 w=x' }, ...sigs],
    txs,
    ESCROW_ATA,
  )
  assert.equal(settled[0].settled.kind, 'paid')
})

test('pred endpoints: config says disabled without an escrow secret', async () => {
  const r = await handle(new Request('https://p/pred/config'), {})
  const body = await r.json()
  assert.equal(body.enabled, false)
  assert.equal((await handle(new Request('https://p/pred/rounds?c=circle01'), {})).status, 503)
})
