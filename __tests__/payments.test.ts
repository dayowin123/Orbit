import { filterSignaturesByMemo, MinimalParsedTx, parseCirclePayments, roundStatus } from '@/lib/chain/payments'
import { buildMemo, ContributionMemo } from '@/lib/memo'
import { amountForUsd, makeQuote } from '@/lib/quote'
import { deploymentOf } from '@/lib/tokens'
import { ata, keys, makeCircle } from './fixtures'

const c = makeCircle() // mainnet, $10 share, keys[0] collects round 1
const USDC = deploymentOf('USDC').mint!
const USDT = deploymentOf('USDT').mint!
const T = 1_765_100_000
let sigN = 0

function memo(over: Partial<ContributionMemo> = {}): string {
  return buildMemo({
    circleId: c.id,
    round: 1,
    member: keys[1],
    usd: 10,
    token: 'USDC',
    priceUsd: 1,
    ts: T,
    ...over,
  })
}

function splIx(from: string, to: string, amount: bigint, mint = USDC, type = 'transferChecked') {
  return {
    program: 'spl-token',
    programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
    parsed: {
      type,
      info:
        type === 'transferChecked'
          ? {
              source: 'src',
              destination: to,
              authority: from,
              mint,
              tokenAmount: { amount: amount.toString(), decimals: 6 },
            }
          : { source: 'src', destination: to, authority: from, amount: amount.toString() },
    },
  }
}

function solIx(from: string, to: string, lamports: bigint) {
  return {
    program: 'system',
    programId: '11111111111111111111111111111111',
    parsed: { type: 'transfer', info: { source: from, destination: to, lamports: Number(lamports) } },
  }
}

function tx(opts: { memo?: string; ixs: any[]; err?: unknown; blockTime?: number; inner?: boolean }): MinimalParsedTx {
  const memoIx = { program: 'spl-memo', programId: 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', parsed: opts.memo }
  const top = [...(opts.memo !== undefined ? [memoIx] : []), ...(opts.inner ? [] : opts.ixs)]
  return {
    blockTime: opts.blockTime ?? T + 20,
    meta: { err: opts.err ?? null, innerInstructions: opts.inner ? [{ instructions: opts.ixs }] : [] },
    transaction: { signatures: [`sig${++sigN}`], message: { instructions: top } },
  }
}

const usdcTo0 = (from = keys[1], amount = 10_000_000n) => splIx(from, ata(keys[0], USDC), amount)

describe('chain payment parsing (multi-token, USD ledger)', () => {
  it('accepts USDC and native SOL contributions and records their USD value', () => {
    const solRaw = amountForUsd(10, 187.42, 9, 50) // what a SOL quote with buffer sends
    const txs = [
      tx({ memo: memo(), ixs: [usdcTo0()] }),
      tx({
        memo: memo({ member: keys[2], token: 'SOL', priceUsd: 187.42 }),
        ixs: [solIx(keys[2], keys[0], solRaw)],
      }),
      tx({
        memo: memo({ round: 2, member: keys[0] }),
        ixs: [splIx(keys[0], ata(keys[1], USDC), 10_000_000n)],
        inner: true,
      }),
      tx({
        memo: memo({ member: keys[3] }),
        ixs: [usdcTo0(keys[3], 10_000_000n)].map((i) => ({
          ...i,
          parsed: { ...i.parsed, type: 'transfer', info: { ...i.parsed.info, amount: '10000000' } },
        })),
      }),
    ]
    const p = parseCirclePayments(txs, c, ata)
    expect(p.map((x) => [x.round, x.payer, x.token])).toEqual([
      [1, keys[1], 'USDC'],
      [1, keys[2], 'SOL'],
      [1, keys[3], 'USDC'],
      [2, keys[0], 'USDC'],
    ])
    const sol = p.find((x) => x.token === 'SOL')!
    expect(sol).toMatchObject({ usdValue: 10, priceUsd: 187.42, mint: null, decimals: 9, recipient: keys[0] })
    expect(sol.amountRaw).toBe(solRaw)
    expect(sol.quotedAt).toBe(T * 1000)
    expect(p[0].amountRaw).toBe(10_000_000n)
  })

  it('end to end: a live full-precision CoinGecko quote → memo → verified payment', () => {
    for (const [token, price, stable] of [
      ['SOL', 61.12867965932511, false],
      ['USDC', 0.9995898065051393, true],
    ] as const) {
      const d = deploymentOf(token)
      const q = makeQuote({
        token,
        coingeckoId: d.coingeckoId,
        usd: 10,
        priceUsd: price,
        decimals: d.decimals,
        stable,
        now: T * 1000,
      })
      const m = memo({ token, priceUsd: q.priceUsd, ts: Math.floor(q.quotedAt / 1000) })
      const ix = d.mint === null ? solIx(keys[1], keys[0], q.amountRaw) : usdcTo0(keys[1], q.amountRaw)
      const p = parseCirclePayments([tx({ memo: m, ixs: [ix] })], c, ata)
      expect(p).toHaveLength(1)
      expect(p[0]).toMatchObject({ token, usdValue: 10, amountRaw: q.amountRaw, priceUsd: q.priceUsd })
    }
  })

  it('accepts a stablecoin quote priced slightly under $1 (rounded up)', () => {
    const raw = amountForUsd(10, 0.9998, 6)
    const p = parseCirclePayments([tx({ memo: memo({ priceUsd: 0.9998 }), ixs: [usdcTo0(keys[1], raw)] })], c, ata)
    expect(p).toHaveLength(1)
    expect(p[0].usdValue).toBe(10)
    // one base unit less does not cover the share at that price
    expect(
      parseCirclePayments([tx({ memo: memo({ priceUsd: 0.9998 }), ixs: [usdcTo0(keys[1], raw - 1n)] })], c, ata),
    ).toEqual([])
  })

  it('rejects wrong memo, recipient, mint, token, amount, signer, collector, timing and failed txs', () => {
    const bad = [
      tx({ memo: memo({ circleId: 'otherid000' }), ixs: [usdcTo0()] }),
      tx({ memo: 'hello', ixs: [usdcTo0()] }),
      tx({ memo: 'orbit:abc123xyz0:1', ixs: [usdcTo0()] }), // v1 memo is not enough
      tx({ ixs: [usdcTo0()] }),
      tx({ memo: memo(), ixs: [splIx(keys[1], ata(keys[2], USDC), 10_000_000n)] }), // wrong collector
      tx({ memo: memo(), ixs: [splIx(keys[1], ata(keys[0], USDC), 10_000_000n, USDT)] }), // wrong mint
      tx({ memo: memo({ token: 'USDT' }), ixs: [usdcTo0()] }), // memo says USDT, sent USDC
      tx({ memo: memo({ token: 'SOL', priceUsd: 200 }), ixs: [usdcTo0()] }), // memo says SOL, sent USDC
      tx({ memo: memo({ token: 'SOL', priceUsd: 200 }), ixs: [solIx(keys[1], keys[0], 49_000_000n)] }), // $9.80 of SOL
      tx({ memo: memo({ token: 'SOL', priceUsd: 200 }), ixs: [solIx(keys[1], keys[2], 60_000_000n)] }), // SOL to wrong wallet
      tx({ memo: memo(), ixs: [usdcTo0(keys[1], 9_999_999n)] }),
      tx({ memo: memo({ usd: 9.99 }), ixs: [usdcTo0()] }), // credits less than the share
      tx({ memo: memo({ member: keys[2] }), ixs: [usdcTo0(keys[1])] }), // memo member != signer
      tx({ memo: memo({ member: keys[0] }), ixs: [usdcTo0(keys[0])] }), // collector paying themselves
      tx({ memo: memo(), ixs: [usdcTo0()], err: { InstructionError: [0, 'x'] } }),
      tx({ memo: memo({ round: 9 }), ixs: [usdcTo0()] }),
      tx({ memo: memo(), ixs: [usdcTo0()], blockTime: T + 601 }), // stale quote replayed later
      tx({ memo: memo(), ixs: [usdcTo0()], blockTime: T - 121 }), // quote from the future
      null,
    ]
    expect(parseCirclePayments(bad, c, ata)).toEqual([])
  })

  it('accepts a quote landing within the allowed window', () => {
    expect(parseCirclePayments([tx({ memo: memo(), ixs: [usdcTo0()], blockTime: T + 600 })], c, ata)).toHaveLength(1)
    expect(parseCirclePayments([tx({ memo: memo(), ixs: [usdcTo0()], blockTime: null as any })], c, ata)).toHaveLength(
      1,
    )
  })

  it('accepts cbBTC, USDT and whETH payments', () => {
    const m = makeCircle()
    const cb = deploymentOf('cbBTC', 'mainnet')
    const raw = amountForUsd(10, 98765.43, 8, 50)
    const t = tx({
      memo: memo({ token: 'cbBTC', priceUsd: 98765.43 }),
      ixs: [splIx(keys[1], ata(keys[0], cb.mint!), raw, cb.mint!)],
    })
    const p = parseCirclePayments([t], m, ata)
    expect(p).toHaveLength(1)
    expect(p[0]).toMatchObject({ token: 'cbBTC', decimals: 8, usdValue: 10 })
    // USDT at its quoted price is accepted
    const usdt = tx({
      memo: memo({ token: 'USDT', priceUsd: 1 }),
      ixs: [splIx(keys[1], ata(keys[0], USDT), 10_000_000n, USDT)],
    })
    expect(parseCirclePayments([usdt], m, ata)[0]).toMatchObject({ token: 'USDT', usdValue: 10 })
    // a memo naming USDT while the transfer moves whETH is rejected
    const wh = deploymentOf('whETH')
    const fake = tx({
      memo: memo({ token: 'USDT', priceUsd: 1 }),
      ixs: [splIx(keys[1], ata(keys[0], wh.mint!), 10_000_000n, wh.mint!)],
    })
    expect(parseCirclePayments([fake], m, ata)).toEqual([])
  })

  it('dedupes double payments keeping the earliest', () => {
    const p = parseCirclePayments(
      [
        tx({ memo: memo(), ixs: [usdcTo0()], blockTime: T + 50 }),
        tx({ memo: memo(), ixs: [usdcTo0()], blockTime: T + 10 }),
      ],
      c,
      ata,
    )
    expect(p).toHaveLength(1)
    expect(p[0].blockTime).toBe(T + 10)
  })

  it('builds round status', () => {
    const p = parseCirclePayments([tx({ memo: memo(), ixs: [usdcTo0()] })], c, ata)
    const s = roundStatus(c, p, 1)
    expect(s.recipient).toBe(keys[0])
    expect(s.paid.map((x) => x.payer)).toEqual([keys[1]])
    expect(s.unpaid).toEqual([keys[2], keys[3]])
    expect(s.complete).toBe(false)
  })

  it('pre-filters signatures by RPC memo field', () => {
    const m = memo()
    const sigs = [
      { signature: 'a', memo: `[${m.length}] ${m}`, err: null },
      { signature: 'b', memo: '[5] hello', err: null },
      { signature: 'c', memo: `[${m.length}] ${m}`, err: { x: 1 } },
      { signature: 'd', memo: null, err: null },
    ]
    expect(filterSignaturesByMemo(sigs, 'abc123xyz0').map((s) => s.signature)).toEqual(['a'])
  })
})
