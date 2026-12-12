import { mnemonicToSeedSync } from '@scure/bip39'
import { balanceProblem, CoinOption, coinStates, pickDefaultCoin } from '@/lib/coin-pick'
import {
  friendlyError,
  GENERIC_COPY,
  isNetworkError,
  OFFLINE_COPY,
  retryDelay,
  RPC_COPY,
  shouldRetry,
} from '@/lib/net-errors'
import { walletErrorMessage } from '@/lib/wallet-errors'
import {
  backupWords,
  deriveEd25519,
  isValidMnemonic,
  keyFromMnemonicSync,
  keyFromSeed,
  newMnemonic,
  SOLANA_PATH,
} from '@/lib/hd-wallet'
import { applyHostEdit, firstEditableRound, removableMembers, removeMember, termsDiffer } from '@/lib/circle/edit'
import { amountForRound, currentRound, potUsd, roundDueDate } from '@/lib/circle/rounds'
import { mergeSync, describeEvent, parseSynced, activityLine } from '@/lib/circle/sync'
import { nowAction } from '@/lib/circle/now'
import { parseCirclePayments, CirclePayment } from '@/lib/chain/payments'
import { buildMemo } from '@/lib/memo'
import { buildNewRoundMemo, entryOpen, formatStake, roundCoin, roundPot, stakeToRaw } from '@/lib/predict'
import { ActivityTx, filterActivity, mergeActivity, parseActivity, activityTitle } from '@/lib/activity'
import { feeTipFor, topUpCheck } from '@/lib/topup'
import { markersInRange, markerText, ringProgress } from '@/lib/live'
import { ata, keys, makeCircle } from './fixtures'

const [A, B, C, D] = keys
const hex = (u: Uint8Array) => Buffer.from(u).toString('hex')
const day = (s: string) => new Date(`${s}T12:00:00Z`)

describe('Pay screen coin: default to a coin you hold, grey out the rest (bug A)', () => {
  const opt = (symbol: CoinOption['symbol'], balanceRaw: bigint | null, needRaw: bigint | null, decimals: number) => ({
    symbol,
    balanceRaw,
    needRaw,
    decimals,
  })
  it('SOL-only wallet opens on SOL; USDC is greyed out with "You have 0 USDC"', () => {
    const states = coinStates(
      [opt('USDC', 0n, 100_000n, 6), opt('USDT', 0n, 100_000n, 6), opt('SOL', 50_000_000n, 700_000n, 9)],
      50_000_000n,
    )
    expect(pickDefaultCoin(states)).toBe('SOL')
    const usdc = states.find((s) => s.symbol === 'USDC')!
    expect(usdc.disabled).toBe(true)
    expect(usdc.note).toBe('You have 0 USDC')
  })
  it('prefers USDC when it is enough, honours a wanted coin, and USDC while balances load', () => {
    const both = coinStates([opt('USDC', 5_000_000n, 100_000n, 6), opt('SOL', 50_000_000n, 700_000n, 9)], 50_000_000n)
    expect(pickDefaultCoin(both)).toBe('USDC')
    expect(pickDefaultCoin(both, 'SOL')).toBe('SOL')
    const loading = coinStates([opt('USDC', null, null, 6), opt('SOL', null, null, 9)], null)
    expect(pickDefaultCoin(loading)).toBe('USDC')
    expect(loading.every((s) => !s.disabled)).toBe(true)
  })
  it('SOL keeps a reserve; tokens need a little SOL for the fee', () => {
    const tight = coinStates([opt('SOL', 1_200_000n, 700_000n, 9)], 1_200_000n)
    expect(tight[0].enough).toBe(false)
    const noFee = coinStates([opt('USDC', 5_000_000n, 100_000n, 6)], 0n)
    expect(noFee[0].note).toBe('Needs a little SOL for the network fee')
  })
  it('checks again before the wallet opens', () => {
    expect(balanceProblem(opt('USDC', 0n, null, 6), 1n, 100_000n)).toMatch(/You have 0 USDC/)
    expect(balanceProblem(opt('USDC', 5_000_000n, null, 6), 1_000_000n, 100_000n)).toBeNull()
  })
})

describe('network errors never show raw text (bug B)', () => {
  const raw = new Error(
    'fetch failed: java.net.UnknownHostException: Unable to resolve host "orbit-coingecko-proxy.bromo981.workers.dev": No address associated with hostname',
  )
  it('maps transport failures to one calm line', () => {
    expect(isNetworkError(raw)).toBe(true)
    expect(friendlyError(raw)).toBe(OFFLINE_COPY)
    expect(friendlyError(new TypeError('Network request failed'))).toBe(OFFLINE_COPY)
    expect(friendlyError(new Error('Price service error 503'))).toBe(OFFLINE_COPY)
    expect(friendlyError(new Error('failed to get recent blockhash: fetch failed'))).toBe(RPC_COPY)
    expect(friendlyError(Object.assign(new Error('x'), { name: 'AbortError' }))).toBe(OFFLINE_COPY)
  })
  it('keeps messages Teza8 wrote, hides technical ones', () => {
    expect(friendlyError(new Error('Not enough SOL for this payment and the network fee'))).toBe(
      'Not enough SOL for this payment and the network fee',
    )
    expect(friendlyError(new Error("TypeError: Cannot read property 'x' of undefined"))).toBe(GENERIC_COPY)
    expect(friendlyError(new Error('see https://example.com/stack'))).toBe(GENERIC_COPY)
    expect(walletErrorMessage(raw, 'sign')).toBe(OFFLINE_COPY)
    expect(walletErrorMessage(new Error('java.lang.IllegalStateException: boom'), 'sign')).not.toMatch(/java/)
  })
  it('retries network failures with backoff', () => {
    expect(shouldRetry(0, raw)).toBe(true)
    expect(shouldRetry(4, raw)).toBe(false)
    expect(shouldRetry(1, new Error('Circle not found'))).toBe(false)
    expect([0, 1, 2, 3, 9].map(retryDelay)).toEqual([1000, 2000, 4000, 8000, 15000])
  })
})

describe("Teza8 Wallet keys: BIP39 + SLIP-0010 (m/44'/501'/0'/0')", () => {
  const ABOUT = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
  it('matches the SLIP-0010 Ed25519 test vector 1', () => {
    const seed = Uint8Array.from(Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex'))
    expect(hex(deriveEd25519(seed, "m/0'").key)).toBe(
      '68e0fe46dfb67e368c75379acec591dad19df3cde26e63b93a8e704f1dade7a3',
    )
    expect(hex(deriveEd25519(seed, "m/0'/1'/2'/2'/1000000000'").key)).toBe(
      '8f94d394a8e8fd6b1bc2f3f49f5c47e385281d5c17e65324b0f62483e37e8793',
    )
  })
  it('matches the BIP39 seed vector and the Solana address wallets derive for it', () => {
    expect(hex(mnemonicToSeedSync(ABOUT))).toBe(
      '5eb00bbddcf069084889a8ab9155568165f5c453ccb85e70811aaed6f6da5fc19a5ac40b389cd370d086206dec8aa6c43daea6690f20ad3d8d48b2d2ce9e38e4',
    )
    expect(SOLANA_PATH).toBe("m/44'/501'/0'/0'")
    expect(keyFromMnemonicSync(ABOUT).address).toBe('HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk')
  })
  it('round trip: new words are valid, derive the same key twice, secret key = seed + public key', () => {
    const words = newMnemonic()
    expect(words.split(' ')).toHaveLength(12)
    expect(isValidMnemonic(words)).toBe(true)
    expect(isValidMnemonic(`  ${words.toUpperCase()} `)).toBe(true)
    expect(isValidMnemonic(words.replace(/\w+$/, 'zzzz'))).toBe(false)
    const a = keyFromMnemonicSync(words)
    const b = keyFromMnemonicSync(words)
    expect(a.address).toBe(b.address)
    expect(hex(a.secretKey)).toBe(hex(b.secretKey))
    expect(hex(a.secretKey.slice(0, 32))).toBe(hex(a.seed))
    expect(keyFromSeed(a.seed).address).toBe(a.address)
    expect(backupWords(words).map((w) => w.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  })
})

describe('host-only Circle edit', () => {
  const circle = makeCircle({ amountUsd: 1, startDate: '2026-12-07', members: [A, B, C, D] })
  const now = day('2026-12-15') // round 2 of 4
  it('changes apply from the next round; earlier rounds keep their terms', () => {
    expect(firstEditableRound(circle, now)).toBe(3)
    const next = applyHostEdit(circle, { name: 'Fam', amountUsd: 2, cadence: 'biweekly', nextDate: '2026-12-24' }, now)
    expect(next.name).toBe('Fam')
    expect(next.schedule).toEqual([
      { from: 1, amountUsd: 1, cadence: 'weekly', date: '2026-12-07' },
      { from: 3, amountUsd: 2, cadence: 'biweekly', date: '2026-12-24' },
    ])
    expect([1, 2, 3, 4].map((r) => amountForRound(next, r))).toEqual([1, 1, 2, 2])
    expect(roundDueDate(next, 2).toISOString().slice(0, 10)).toBe('2026-12-14')
    expect(roundDueDate(next, 4).toISOString().slice(0, 10)).toBe('2027-01-07')
    expect(currentRound(next, day('2026-12-20')).round).toBe(2)
    expect(currentRound(next, day('2026-12-26')).round).toBe(3)
    expect(currentRound(next, day('2027-01-22')).stage).toBe('completed')
    expect(potUsd(next, 3)).toBe(6)
    expect(termsDiffer(circle, next)).toBe(true)
  })
  it('a round-1 payment at the old share still verifies after the edit', () => {
    const next = applyHostEdit(circle, { amountUsd: 5 }, now)
    const m = buildMemo({
      circleId: circle.id,
      round: 1,
      member: B,
      usd: 1,
      token: 'USDC',
      priceUsd: 1,
      ts: 1_765_100_000,
    })
    const tx = {
      blockTime: 1_765_100_020,
      meta: { err: null, innerInstructions: [] },
      transaction: {
        signatures: ['s1'],
        message: {
          instructions: [
            { program: 'spl-memo', programId: 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', parsed: m },
            {
              program: 'spl-token',
              parsed: {
                type: 'transferChecked',
                info: {
                  source: 's',
                  destination: ata(A, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'),
                  authority: B,
                  mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
                  tokenAmount: { amount: '1000000', decimals: 6 },
                },
              },
            },
          ],
        },
      },
    }
    expect(parseCirclePayments([tx], next, ata)).toHaveLength(1)
  })
  it('rejects dates in the past or before the current round, and bad shares', () => {
    expect(() => applyHostEdit(circle, { nextDate: '2026-12-10' }, now)).toThrow(/after the current round/)
    expect(() => applyHostEdit(circle, { amountUsd: 0 }, now)).toThrow(/between/)
    expect(() => applyHostEdit(circle, { name: ' ' }, now)).toThrow(/name/)
    const done = makeCircle({ startDate: '2026-01-05', members: [A, B] })
    expect(() => applyHostEdit(done, { amountUsd: 3 }, day('2026-12-15'))).toThrow(/can no longer change/)
    expect(applyHostEdit(done, { name: 'Renamed' }, day('2026-12-15')).name).toBe('Renamed')
  })
  it('before the start, an edit simply replaces the terms', () => {
    const early = makeCircle({ startDate: '2026-12-20', members: [A, B] })
    const next = applyHostEdit(early, { amountUsd: 3, nextDate: '2026-12-22' }, now)
    expect(next.schedule).toBeUndefined()
    expect(next.startDate).toBe('2026-12-22')
    expect(next.amountUsd).toBe(3)
  })
  it('only unpaid members whose payout has not started can be removed', () => {
    const paid = [{ payer: D, round: 1 } as CirclePayment]
    expect(removableMembers(circle, paid, A, now)).toEqual([C])
    expect(removeMember(circle, C).members).toEqual([A, B, D])
  })
  it('members get an "updated by host" alert; the host does not', () => {
    const next = applyHostEdit(circle, { amountUsd: 2 }, now)
    const server = [
      {
        circle: next,
        host: A,
        version: 2,
        updatedAt: 1,
        profiles: {},
        activity: [{ t: 1, kind: 'edit' as const, who: A }],
      },
    ]
    const known = { [circle.id]: circle.members }
    const forB = mergeSync([circle], known, server, B)
    expect(forB.events).toEqual([{ kind: 'updated', circle: next, by: A }])
    expect(describeEvent(forB.events[0], () => 'Gwin').title).toBe('Family Circle was updated by the host')
    expect(mergeSync([circle], known, server, A).events).toEqual([])
    expect(activityLine(server[0].activity[0], () => 'Gwin')).toBe('Gwin updated the Circle')
    const parsed = parseSynced({ ...server[0], circle: { ...next, schedule: [{ from: 2, amountUsd: 1 }] } })
    expect(parsed?.circle.schedule).toBeUndefined()
    expect(parseSynced(server[0])?.circle.schedule).toHaveLength(2)
  })
})

describe('Now card: one clear next action', () => {
  const circle = makeCircle({ amountUsd: 0.1, startDate: '2026-12-12', members: [A, B, C] })
  const nameOf = (a: string) => (a === A ? 'Gwin' : a === B ? 'Sam' : 'Ade')
  const pay = (payer: string): CirclePayment => ({ round: 1, payer }) as CirclePayment
  it('tells a payer exactly what to pay, to whom and by when', () => {
    const n = nowAction(circle, [], B, nameOf, day('2026-12-12'))
    expect(n.kind).toBe('pay')
    expect(n.title).toBe('Pay $0.10 to Gwin by Sat, Dec 12')
    expect(n.chip).toBe('Pay now')
  })
  it('the collector waits for the rest; a paid member sees their turn', () => {
    expect(nowAction(circle, [pay(B)], A, nameOf, day('2026-12-13')).title).toBe('Waiting for 1 of 2 to pay')
    const n = nowAction(circle, [pay(B), pay(C)], B, nameOf, day('2026-12-13'))
    expect(n.title).toBe('You collect next on Dec 19')
    expect(nowAction(makeCircle({ members: [A] }), [], A, nameOf).kind).toBe('invite')
  })
})

describe('predictions: SOL stakes by default, USDC optional', () => {
  it('memo carries k=sol only for SOL rounds (prefix unchanged)', () => {
    const base = {
      id: 'abc123',
      circleId: 'circle01',
      asset: 'sol' as const,
      lock: 1800001800,
      end: 1800003600,
      guess: 150,
    }
    expect(buildNewRoundMemo({ ...base, coin: 'sol' })).toBe(
      'orbit:p1 new id=abc123 c=circle01 a=sol lock=1800001800 end=1800003600 g=150 k=sol',
    )
    expect(buildNewRoundMemo({ ...base, coin: 'usdc' })).not.toMatch(/ k=/)
  })
  it('stakes in SOL lamports or USDC units', () => {
    expect(stakeToRaw('0.05', 'sol')).toBe(50_000_000n)
    expect(stakeToRaw('5', 'usdc')).toBe(5_000_000n)
    expect(() => stakeToRaw('0.0001', 'sol')).toThrow(/smallest/)
    expect(() => stakeToRaw('1.1234567', 'usdc')).toThrow(/USDC/)
    expect(formatStake(0.2, 'sol')).toBe('0.2 SOL')
    expect(roundCoin({ coin: undefined })).toBe('usdc')
    expect(roundPot({ pot: undefined, potUsdc: 7 })).toBe(7)
  })
  it('entries lock a few seconds before the cutoff on the client', () => {
    expect(entryOpen(1000, 990)).toBe(true)
    expect(entryOpen(1000, 996)).toBe(false)
    expect(entryOpen(1000, 1001)).toBe(false)
  })
  it('live view helpers: guess markers near the price, ring empties toward the cutoff', () => {
    expect(
      markersInRange(
        [
          { value: 150, label: 'a' },
          { value: 300, label: 'b' },
        ],
        151,
      ),
    ).toEqual([150])
    expect(markerText({ value: 300, label: 'Sam' }, 140, 160)).toBe('↑ Sam $300.00')
    expect(ringProgress(0, 100, 25_000)).toBe(0.75)
    expect(ringProgress(0, 100, 200_000)).toBe(0)
  })
})

describe('activity: one clean row per transaction', () => {
  const T8 = D
  const keyed = (k: string, signer = false) => ({ pubkey: k, signer })
  const solTx = (from: string, to: string, lamports: number, memo?: string): ActivityTx => ({
    blockTime: 1_765_000_000,
    meta: { err: null, fee: 5000, preBalances: [1e9, 0, 1], postBalances: [1e9 - lamports - 5000, lamports, 1] },
    transaction: {
      signatures: ['sigSol'],
      message: {
        accountKeys: [keyed(from, true), keyed(to), keyed('11111111111111111111111111111111')],
        instructions: memo ? [{ program: 'spl-memo', parsed: memo }] : [],
      },
    },
  })
  const usdcTx = (from: string, to: string, amount: number): ActivityTx => ({
    blockTime: 1_765_000_100,
    meta: {
      err: null,
      fee: 5000,
      preBalances: [1e9, 2e6, 2e6, 1],
      postBalances: [1e9 - 5000, 2e6, 2e6, 1],
      preTokenBalances: [
        {
          accountIndex: 1,
          mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          owner: from,
          uiTokenAmount: { amount: '9000000', decimals: 6 },
        },
        {
          accountIndex: 2,
          mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          owner: to,
          uiTokenAmount: { amount: '0', decimals: 6 },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 1,
          mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          owner: from,
          uiTokenAmount: { amount: String(9000000 - amount), decimals: 6 },
        },
        {
          accountIndex: 2,
          mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          owner: to,
          uiTokenAmount: { amount: String(amount), decimals: 6 },
        },
      ],
    },
    transaction: {
      signatures: ['sigUsdc'],
      message: {
        accountKeys: [keyed(from, true), keyed('ataFrom'), keyed('ataTo'), keyed('Tokenkeg')],
        instructions: [],
      },
    },
  })
  const mints = { EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: 'USDC', id: 'usd-coin' } }
  it('SOL send: amount without the fee, counterpart, direction', () => {
    const it = parseActivity(solTx(A, B, 50_000_000), A, 'phantom', { mints })!
    expect(it).toMatchObject({
      kind: 'sent',
      direction: 'out',
      symbol: 'SOL',
      amount: 0.05,
      counterpart: B,
      feeSol: 0.000005,
    })
    expect(activityTitle(it, (a) => (a === B ? 'Sam' : null))).toBe('Sent to Sam')
  })
  it('USDC receive, from the receiver side', () => {
    const it = parseActivity(usdcTx(A, B, 2_500_000), B, 'teza8', { mints })!
    expect(it).toMatchObject({
      kind: 'received',
      direction: 'in',
      symbol: 'USDC',
      amount: 2.5,
      counterpart: A,
      coinId: 'usd-coin',
    })
  })
  it('top up Phantom -> Teza8 Wallet and Circle payments are labelled', () => {
    const top = parseActivity(solTx(A, T8, 10_000_000), T8, 'teza8', { mints, otherWallet: A })!
    expect(top.kind).toBe('topup')
    expect(activityTitle(top, () => null)).toBe('Top up from Phantom')
    const m = buildMemo({ circleId: 'abc123xyz0', round: 1, member: A, usd: 1, token: 'SOL', priceUsd: 150, ts: 1 })
    const circ = parseActivity(solTx(A, B, 7_000_000, m), A, 'phantom', { mints })!
    expect(circ.kind).toBe('circle')
    expect(circ.circleId).toBe('abc123xyz0')
    const stake = parseActivity(solTx(A, B, 7_000_000, 'orbit:p1 join id=abc123 g=150'), A, 'phantom', { mints })!
    expect(stake.kind).toBe('stake')
  })
  it('filters and merges both wallets newest first', () => {
    const a = parseActivity(solTx(A, B, 1e7), A, 'phantom', { mints })!
    const b = { ...parseActivity(usdcTx(A, B, 1e6), B, 'teza8', { mints })!, time: 1_765_000_500 }
    const all = mergeActivity([[a], [b], [a]])
    expect(all.map((x) => x.wallet)).toEqual(['teza8', 'phantom'])
    expect(filterActivity(all, 'sent')).toEqual([a])
    expect(filterActivity(all, 'received')).toEqual([b])
    expect(filterActivity(all, 'circles')).toEqual([])
  })
})

describe('top up from Phantom', () => {
  it('adds a little SOL to a USDC top up when the Teza8 Wallet has none', () => {
    expect(feeTipFor('USDC', 0n)).toBe(3_000_000n)
    expect(feeTipFor('USDC', 5_000_000n)).toBe(0n)
    expect(feeTipFor('SOL', 0n)).toBe(0n)
  })
  it('checks the Phantom balance and the first SOL minimum', () => {
    expect(topUpCheck({ coin: 'USDC', amountRaw: 5_000_000n, phantomBalanceRaw: 0n, teza8SolRaw: 0n })).toEqual({
      ok: false,
      error: 'You have 0 USDC in Phantom',
    })
    expect(
      topUpCheck({ coin: 'SOL', amountRaw: 500_000n, phantomBalanceRaw: 1_000_000_000n, teza8SolRaw: 0n }).ok,
    ).toBe(false)
    expect(
      topUpCheck({ coin: 'SOL', amountRaw: 10_000_000n, phantomBalanceRaw: 1_000_000_000n, teza8SolRaw: 0n }).ok,
    ).toBe(true)
  })
})
