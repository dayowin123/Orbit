/**
 * Teza8 prediction rounds: friends in a Circle stake USDC on where SOL or BTC will be at a set time.
 * The closest guess takes the whole pot. No database: every round and stake is a memo'd USDC transfer
 * to the Teza8 escrow wallet, so the chain is the ledger. A cron on this Worker reads the escrow's
 * history, prices each finished round with CoinGecko, and pays the winner from the escrow.
 *
 * Memos (one line each, readable on any explorer):
 *   orbit:p1 new id=<id> c=<circleId> a=<sol|btc> lock=<unix> end=<unix> g=<guessUsd>   (creates + first stake)
 *   orbit:p1 join id=<id> g=<guessUsd>                                                  (a stake)
 *   orbit:p1 paid id=<id> px=<priceUsd> w=<wallet,...>                                  (escrow paid the winner)
 *   orbit:p1 refund id=<id>                                                             (one player: stake returned)
 *
 * One open round per Circle: a `new` memo for a Circle that already has an open round (same coin
 * and same asset, landed before that round's cutoff) is read as a join of the open round, so
 * everyone ends up in one pot. Settlements this Worker writes carry `m=1` ("merge aware"). A
 * settlement without it was written by an older Worker that settled each round on its own; reading
 * one un-merges the rounds involved, so history and old payouts read exactly as they were paid.
 *
 * A round can be staked in SOL instead of USDC: `new` carries `k=sol` (no k means USDC, so every
 * older memo reads the same). Joins use the round's coin, and payouts go back in that coin.
 *
 * Rules: stakes count only if they land on chain before `lock` (halfway through the round), are at
 * least the coin's minimum, and are the wallet's first entry. Ties split the pot evenly. A stake
 * that lands after the cutoff (or a second stake from the same wallet) is not entered: it is sent
 * back to its owner when the round settles.
 * The escrow's private key lives only in the Worker secret PRED_ESCROW_SECRET (never in the app).
 * Zero dependencies: Solana transactions are built and signed here with WebCrypto Ed25519.
 */

import { fetchCoinGecko } from './upstream.mjs'

export const PRED_PREFIX = 'orbit:p1'
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
export const USDC_DECIMALS = 6
export const MIN_STAKE_RAW = 100_000n // 0.10 USDC
export const MAX_STAKE_RAW = 10_000_000_000n // 10,000 USDC
/**
 * Stake coins. A round is staked and paid in one coin: SOL (memo k=sol, the app's default) or
 * USDC (memo without k, which is how every round before SOL stakes was written).
 */
export const COINS = {
  usdc: { decimals: USDC_DECIMALS, min: MIN_STAKE_RAW, max: MAX_STAKE_RAW },
  sol: { decimals: 9, min: 1_000_000n, max: 100_000_000_000n }, // 0.001 SOL .. 100 SOL
}
const SYSTEM_PROGRAM = '11111111111111111111111111111111'
export const ASSETS = { sol: 'solana', btc: 'bitcoin' }
export const MAX_ROUND_S = 7 * 86_400
/** Round lengths the app offers (5 min .. 24 h). Guesses close halfway, so a 5 min round takes entries for 2.5 min. */
export const DURATIONS_S = [5 * 60, 15 * 60, 3600, 2 * 3600, 4 * 3600, 86_400]
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
const ID_RE = /^[a-z0-9]{6,12}$/
const CIRCLE_RE = /^[a-z0-9]{6,16}$/
const NUM_RE = /^\d{1,9}(\.\d{1,8})?$/

// ---------- base58 ----------
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
export function b58encode(bytes) {
  let n = 0n
  for (const b of bytes) n = n * 256n + BigInt(b)
  let s = ''
  while (n > 0n) {
    s = B58[Number(n % 58n)] + s
    n /= 58n
  }
  for (const b of bytes) {
    if (b !== 0) break
    s = '1' + s
  }
  return s
}
export function b58decode(str) {
  let n = 0n
  for (const c of str) {
    const i = B58.indexOf(c)
    if (i < 0) throw new Error('Invalid base58')
    n = n * 58n + BigInt(i)
  }
  const out = []
  while (n > 0n) {
    out.unshift(Number(n % 256n))
    n /= 256n
  }
  for (const c of str) {
    if (c !== '1') break
    out.unshift(0)
  }
  return Uint8Array.from(out)
}

// ---------- memos ----------
function kvOf(text, verb) {
  const parts = String(text).trim().split(/\s+/)
  if (parts[0] !== PRED_PREFIX || parts[1] !== verb) return null
  const kv = {}
  for (const p of parts.slice(2)) {
    const i = p.indexOf('=')
    if (i <= 0) return null
    kv[p.slice(0, i)] = p.slice(i + 1)
  }
  return kv
}

/** Memo text from getSignaturesForAddress ("[37] orbit:p1 ...", several memos joined with "; "). */
export function memosOf(raw) {
  if (!raw) return []
  return String(raw)
    .split(/;\s*/)
    .map((m) => m.replace(/^\[\d+\]\s*/, '').trim())
    .filter(Boolean)
}

export function parsePredMemo(text) {
  let kv
  if ((kv = kvOf(text, 'new'))) {
    const { id, c, a, lock, end, g } = kv
    if (!ID_RE.test(id ?? '') || !CIRCLE_RE.test(c ?? '') || !ASSETS[a]) return null
    if (!/^\d{9,11}$/.test(lock ?? '') || !/^\d{9,11}$/.test(end ?? '') || !NUM_RE.test(g ?? '')) return null
    const L = Number(lock)
    const E = Number(end)
    if (!(E - L >= 60) || !(Number(g) > 0)) return null
    const coin = kv.k === undefined ? 'usdc' : kv.k
    if (!COINS[coin]) return null
    return { kind: 'new', id, circleId: c, asset: a, lock: L, end: E, guess: Number(g), coin }
  }
  if ((kv = kvOf(text, 'join'))) {
    if (!ID_RE.test(kv.id ?? '') || !NUM_RE.test(kv.g ?? '') || !(Number(kv.g) > 0)) return null
    return { kind: 'join', id: kv.id, guess: Number(kv.g) }
  }
  if ((kv = kvOf(text, 'paid'))) {
    if (!ID_RE.test(kv.id ?? '')) return null
    return {
      kind: 'paid',
      id: kv.id,
      priceUsd: Number(kv.px),
      winners: String(kv.w ?? '')
        .split(',')
        .filter(Boolean),
      mergeAware: kv.m === '1',
    }
  }
  if ((kv = kvOf(text, 'refund'))) {
    if (!ID_RE.test(kv.id ?? '')) return null
    return { kind: 'refund', id: kv.id, mergeAware: kv.m === '1' }
  }
  return null
}

// ---------- reading stakes from a parsed transaction ----------
function allIxs(tx) {
  const top = tx?.transaction?.message?.instructions ?? []
  const inner = (tx?.meta?.innerInstructions ?? []).flatMap((i) => i.instructions ?? [])
  return [...top, ...inner]
}

/**
 * The stake in a parsed tx. USDC: a transferChecked/transfer of USDC into the escrow's USDC
 * account, signed by the player. SOL: the first System transfer into the escrow wallet (the
 * fee tip that follows it is not part of the stake). Returns { player, source, amountRaw } or null;
 * for SOL, source is the player's wallet (where a payout goes).
 */
export function stakeOf(tx, escrowAta, coin = 'usdc', escrow = null) {
  if (!tx || tx.meta?.err) return null
  if (coin === 'sol') {
    for (const ix of allIxs(tx)) {
      const p = ix?.parsed
      if (!p || typeof p !== 'object' || ix.program !== 'system' || p.type !== 'transfer') continue
      const info = p.info ?? {}
      if (!escrow || info.destination !== escrow) continue
      return { player: info.source, source: info.source, amountRaw: BigInt(info.lamports ?? 0) }
    }
    return null
  }
  for (const ix of allIxs(tx)) {
    const p = ix?.parsed
    if (!p || typeof p !== 'object' || ix.program !== 'spl-token') continue
    const info = p.info ?? {}
    if (info.destination !== escrowAta) continue
    if (p.type === 'transferChecked' && info.mint === USDC_MINT) {
      return { player: info.authority, source: info.source, amountRaw: BigInt(info.tokenAmount?.amount ?? '0') }
    }
    if (p.type === 'transfer') {
      return { player: info.authority, source: info.source, amountRaw: BigInt(info.amount ?? '0') }
    }
  }
  return null
}

/**
 * Builds rounds from the escrow's history. `sigs` are getSignaturesForAddress rows (newest first),
 * `txs` maps signature -> parsed transaction (only needed for new/join rows).
 *
 * A `new` memo for a Circle whose open round has the same coin and asset (and that lands before the
 * open round's cutoff) joins that open round: the record goes into the open round (tagged with the
 * id it was written under) and the would-be round is kept aside with `mergedInto`. Joins written to
 * that id follow it. If an older Worker settled either round on its own (a settlement without m=1),
 * the merge is undone, so nobody is ever paid twice or left out.
 */
export function buildRounds(sigs, txs, escrowAta, escrow = null) {
  const rounds = new Map()
  const unmerge = (child) => {
    const target = rounds.get(child.mergedInto)
    if (target) {
      target.entries = target.entries.filter((e) => e.from !== child.id)
      target.late = target.late.filter((e) => e.from !== child.id)
    }
    delete child.mergedInto
  }
  const enter = (r, record) => {
    // After the cutoff, or a second stake from the same wallet: not entered, refunded at settlement.
    if (record.at > r.lock || r.entries.some((e) => e.player === record.player)) {
      if (!r.settled) r.late.push(record)
      return
    }
    r.entries.push(record)
  }
  const chronological = [...sigs].filter((s) => !s.err).reverse()
  for (const s of chronological) {
    for (const text of memosOf(s.memo)) {
      const m = parsePredMemo(text)
      if (!m) continue
      if (m.kind === 'paid' || m.kind === 'refund') {
        const r = rounds.get(m.id)
        if (r) {
          if (r.mergedInto) unmerge(r)
          else if (!m.mergeAware) for (const child of rounds.values()) if (child.mergedInto === r.id) unmerge(child)
          r.settled = { kind: m.kind, priceUsd: m.priceUsd ?? null, winners: m.winners ?? [], signature: s.signature }
        }
        continue
      }
      const tx = txs.get(s.signature)
      const coin = m.kind === 'new' ? m.coin : (rounds.get(m.id)?.coin ?? 'usdc')
      const stake = stakeOf(tx, escrowAta, coin, escrow)
      const at = s.blockTime ?? tx?.blockTime ?? null
      if (!stake || at == null) continue
      if (m.kind === 'new') {
        if (rounds.has(m.id)) continue
        if (m.end - at > MAX_ROUND_S || m.lock <= at) continue
        const open = [...rounds.values()]
          .filter(
            (x) =>
              x.circleId === m.circleId &&
              !x.mergedInto &&
              !x.settled &&
              x.asset === m.asset &&
              x.coin === m.coin &&
              at < x.lock,
          )
          .sort((a, b) => a.createdAt - b.createdAt)[0]
        rounds.set(m.id, {
          id: m.id,
          circleId: m.circleId,
          asset: m.asset,
          coin: m.coin,
          coingeckoId: ASSETS[m.asset],
          createdAt: at,
          lock: m.lock,
          end: m.end,
          entries: [],
          late: [],
          settled: null,
          ...(open ? { mergedInto: open.id } : {}),
        })
      }
      const r = rounds.get(m.id)
      if (!r) continue
      if (r.mergedInto && rounds.get(r.mergedInto)?.settled) {
        // A stake written to a merged id after the open round was already paid: it was not in that
        // pot, so the id stands on its own again with only the stakes that came later.
        delete r.mergedInto
        r.entries = []
        r.late = []
      }
      const limits = COINS[r.coin]
      if (stake.amountRaw < limits.min || stake.amountRaw > limits.max) continue
      const record = {
        player: stake.player,
        source: stake.source,
        guess: m.guess,
        amountRaw: stake.amountRaw,
        signature: s.signature,
        at,
      }
      enter(r, record)
      const target = r.mergedInto ? rounds.get(r.mergedInto) : null
      if (target && !target.settled) enter(target, { ...record, from: r.id })
    }
  }
  return [...rounds.values()].filter((r) => !r.mergedInto)
}

/** The open round of a Circle (entries still allowed), oldest first, or null. */
export function openRoundOf(rounds, circleId, nowS) {
  return (
    rounds.filter((r) => r.circleId === circleId && entryOpen(r, nowS)).sort((a, b) => a.createdAt - b.createdAt)[0] ??
    null
  )
}

/**
 * Closest guess wins; ties split evenly (remainder to the earliest winner). Stakes that missed the
 * cutoff come back to their owners in `refunds`. Pure.
 */
export function decide(round, priceUsd) {
  const d = decideEntries(round, priceUsd)
  return {
    ...d,
    refunds: (round.late ?? []).map((e) => ({ player: e.player, source: e.source, amountRaw: e.amountRaw })),
  }
}

function decideEntries(round, priceUsd) {
  const pot = round.entries.reduce((a, e) => a + e.amountRaw, 0n)
  if (round.entries.length === 1) {
    const e = round.entries[0]
    return { kind: 'refund', pot, payouts: [{ player: e.player, source: e.source, amountRaw: pot }] }
  }
  const best = Math.min(...round.entries.map((e) => Math.abs(e.guess - priceUsd)))
  const winners = round.entries.filter((e) => Math.abs(Math.abs(e.guess - priceUsd) - best) < 1e-9)
  const share = pot / BigInt(winners.length)
  const rest = pot - share * BigInt(winners.length)
  return {
    kind: 'paid',
    pot,
    payouts: winners.map((w, i) => ({ player: w.player, source: w.source, amountRaw: share + (i === 0 ? rest : 0n) })),
  }
}

export function publicRound(r, now) {
  const coin = r.coin ?? 'usdc'
  const scale = 10 ** COINS[coin].decimals
  const pot = r.entries.reduce((a, e) => a + e.amountRaw, 0n)
  const status = r.settled ? 'settled' : now < r.lock ? 'open' : now < r.end ? 'locked' : 'settling'
  return {
    id: r.id,
    circleId: r.circleId,
    asset: r.asset,
    coin,
    coingeckoId: r.coingeckoId,
    createdAt: r.createdAt,
    lock: r.lock,
    end: r.end,
    status,
    pot: Number(pot) / scale,
    // Kept for app builds before SOL stakes (they read USDC fields).
    potUsdc: coin === 'usdc' ? Number(pot) / scale : 0,
    entries: r.entries.map((e) => ({
      player: e.player,
      guess: e.guess,
      stake: Number(e.amountRaw) / scale,
      stakeUsdc: coin === 'usdc' ? Number(e.amountRaw) / scale : 0,
      signature: e.signature,
    })),
    late: (r.late ?? []).length,
    settled: r.settled,
    result: resultOf(r),
  }
}

/**
 * What the result screen shows once a round is settled: the final price, each winner with their
 * guess and payout, or why the stake came back. Null while the round runs.
 */
export function resultOf(r) {
  if (!r.settled) return null
  const coin = r.coin ?? 'usdc'
  const scale = 10 ** COINS[coin].decimals
  const pot = r.entries.reduce((a, e) => a + e.amountRaw, 0n)
  if (r.settled.kind === 'refund' || r.entries.length < 2) {
    const e = r.entries[0]
    return {
      kind: 'refund',
      reason: 'solo',
      priceUsd: r.settled.priceUsd ?? null,
      winners: [],
      refunds: e ? [{ player: e.player, guess: e.guess, amount: Number(e.amountRaw) / scale }] : [],
      pot: Number(pot) / scale,
      signature: r.settled.signature,
    }
  }
  const px = r.settled.priceUsd
  const named = new Set(r.settled.winners)
  const winners = r.entries.filter((e) => named.has(e.player))
  const share = winners.length ? pot / BigInt(winners.length) : 0n
  const rest = pot - share * BigInt(winners.length || 1)
  return {
    kind: 'paid',
    reason: winners.length > 1 ? 'tie' : 'closest',
    priceUsd: typeof px === 'number' && Number.isFinite(px) ? px : null,
    winners: winners.map((w, i) => ({
      player: w.player,
      guess: w.guess,
      amount: Number(share + (i === 0 && winners.length ? rest : 0n)) / scale,
    })),
    refunds: [],
    pot: Number(pot) / scale,
    signature: r.settled.signature,
  }
}

/** Can a stake still enter this round? Entries close at `lock`, with a few seconds of margin. */
export const ENTRY_MARGIN_S = 5
export function entryOpen(r, nowS) {
  return !!r && !r.settled && nowS < r.lock - ENTRY_MARGIN_S
}

// ---------- keys, ATA, transaction building ----------
export function parseSecret(secret) {
  const s = String(secret || '').trim()
  if (!s) return null
  const bytes = s.startsWith('[') ? Uint8Array.from(JSON.parse(s)) : b58decode(s)
  if (bytes.length !== 64) throw new Error('PRED_ESCROW_SECRET must be a 64-byte Solana secret key')
  return { seed: bytes.slice(0, 32), pub: bytes.slice(32) }
}

const b64url = (u8) =>
  btoa(String.fromCharCode(...u8))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

export async function signer(secret) {
  const k = parseSecret(secret)
  if (!k) return null
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'OKP', crv: 'Ed25519', d: b64url(k.seed), x: b64url(k.pub) },
    { name: 'Ed25519' },
    false,
    ['sign'],
  )
  return {
    address: b58encode(k.pub),
    pub: k.pub,
    sign: async (msg) => new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, key, msg)),
  }
}

// Associated token address = PDA(owner, token program, mint) under the ATA program. Needs an
// "is on curve" check, done here with BigInt Ed25519 point decompression.
const P = 2n ** 255n - 19n
const D = (-121665n * modInv(121666n)) % P
function mod(a) {
  const r = a % P
  return r >= 0n ? r : r + P
}
function modPow(b, e) {
  let r = 1n
  b = mod(b)
  while (e > 0n) {
    if (e & 1n) r = mod(r * b)
    b = mod(b * b)
    e >>= 1n
  }
  return r
}
function modInv(a) {
  return modPow(a, P - 2n)
}
export function isOnCurve(bytes) {
  const b = Uint8Array.from(bytes)
  b[31] &= 0x7f
  let y = 0n
  for (let i = 31; i >= 0; i--) y = (y << 8n) + BigInt(b[i])
  if (y >= P) return false
  const y2 = mod(y * y)
  const u = mod(y2 - 1n)
  const v = mod(D * y2 + 1n)
  const x2 = mod(u * modInv(v))
  if (x2 === 0n) return true
  return modPow(x2, (P - 1n) / 2n) === 1n
}

async function sha256(...parts) {
  const len = parts.reduce((a, p) => a + p.length, 0)
  const buf = new Uint8Array(len)
  let o = 0
  for (const p of parts) {
    buf.set(p, o)
    o += p.length
  }
  return new Uint8Array(await crypto.subtle.digest('SHA-256', buf))
}

const ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'
export async function ataAddress(owner, mint = USDC_MINT) {
  const seeds = [b58decode(owner), b58decode(TOKEN_PROGRAM), b58decode(mint)]
  const pda = new TextEncoder().encode('ProgramDerivedAddress')
  const prog = b58decode(ATA_PROGRAM)
  for (let bump = 255; bump >= 0; bump--) {
    const h = await sha256(...seeds, Uint8Array.of(bump), prog, pda)
    if (!isOnCurve(h)) return b58encode(h)
  }
  throw new Error('No ATA')
}

function compactU16(n) {
  const out = []
  let v = n
  for (;;) {
    let b = v & 0x7f
    v >>= 7
    if (v) b |= 0x80
    out.push(b)
    if (!v) return out
  }
}
function u64le(n) {
  const out = new Uint8Array(8)
  let v = BigInt(n)
  for (let i = 0; i < 8; i++) {
    out[i] = Number(v & 0xffn)
    v >>= 8n
  }
  return out
}

/**
 * Legacy transaction from the escrow (fee payer + only signer): one USDC transferChecked per payout
 * (escrow ATA -> the token account the player staked from), then a memo. Returns the message bytes.
 */
export function buildPayoutMessage({ escrow, escrowAta, payouts, memo, blockhash, coin = 'usdc' }) {
  if (coin === 'sol') return buildSolPayoutMessage({ escrow, payouts, memo, blockhash })
  const writable = [escrowAta, ...new Set(payouts.map((p) => p.source))].filter((a) => a !== escrow)
  const readonly = [USDC_MINT, TOKEN_PROGRAM, MEMO_PROGRAM]
  const keys = [escrow, ...writable, ...readonly]
  const idx = (k) => keys.indexOf(k)
  const ixs = payouts.map((p) => ({
    program: idx(TOKEN_PROGRAM),
    accounts: [idx(escrowAta), idx(USDC_MINT), idx(p.source), idx(escrow)],
    data: Uint8Array.from([12, ...u64le(p.amountRaw), USDC_DECIMALS]),
  }))
  ixs.push({ program: idx(MEMO_PROGRAM), accounts: [idx(escrow)], data: new TextEncoder().encode(memo) })
  const bytes = [1, 0, readonly.length, ...compactU16(keys.length)]
  for (const k of keys) bytes.push(...padKey(b58decode(k)))
  bytes.push(...padKey(b58decode(blockhash)))
  bytes.push(...compactU16(ixs.length))
  for (const ix of ixs) {
    bytes.push(ix.program, ...compactU16(ix.accounts.length), ...ix.accounts, ...compactU16(ix.data.length), ...ix.data)
  }
  return Uint8Array.from(bytes)
}
/** SOL payouts: one System transfer per payout (escrow -> the player's wallet), then a memo. */
export function buildSolPayoutMessage({ escrow, payouts, memo, blockhash }) {
  const writable = [...new Set(payouts.map((p) => p.source))].filter((a) => a !== escrow)
  const readonly = [SYSTEM_PROGRAM, MEMO_PROGRAM]
  const keys = [escrow, ...writable, ...readonly]
  const idx = (k) => keys.indexOf(k)
  const u32le = (n) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff]
  const ixs = payouts.map((p) => ({
    program: idx(SYSTEM_PROGRAM),
    accounts: [idx(escrow), idx(p.source)],
    data: Uint8Array.from([...u32le(2), ...u64le(p.amountRaw)]),
  }))
  ixs.push({ program: idx(MEMO_PROGRAM), accounts: [idx(escrow)], data: new TextEncoder().encode(memo) })
  const bytes = [1, 0, readonly.length, ...compactU16(keys.length)]
  for (const k of keys) bytes.push(...padKey(b58decode(k)))
  bytes.push(...padKey(b58decode(blockhash)))
  bytes.push(...compactU16(ixs.length))
  for (const ix of ixs) {
    bytes.push(ix.program, ...compactU16(ix.accounts.length), ...ix.accounts, ...compactU16(ix.data.length), ...ix.data)
  }
  return Uint8Array.from(bytes)
}

function padKey(b) {
  if (b.length === 32) return b
  const out = new Uint8Array(32)
  out.set(b, 32 - b.length)
  return out
}

export function serializeTx(sig, message) {
  return Uint8Array.from([...compactU16(1), ...sig, ...message])
}

// ---------- RPC + CoinGecko ----------
async function rpc(env, deps, method, params) {
  const urls = [env.SOLANA_RPC_URL, 'https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com'].filter(
    Boolean,
  )
  let last
  for (const url of urls) {
    try {
      const res = await (deps.fetch ?? fetch)(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      })
      const body = await res.json()
      if (body.error) throw new Error(body.error.message || 'RPC error')
      return body.result
    } catch (e) {
      last = e
    }
  }
  throw last ?? new Error('RPC unreachable')
}

const txCache = new Map()
export async function loadRounds(env, deps = {}) {
  const escrow = deps.escrow ?? (await signer(env.PRED_ESCROW_SECRET))?.address
  if (!escrow) return { escrow: null, rounds: [] }
  const escrowAta = await ataAddress(escrow)
  const sigs = (await rpc(env, deps, 'getSignaturesForAddress', [escrow, { limit: 1000 }])) ?? []
  const need = sigs.filter((s) => !s.err && memosOf(s.memo).some((m) => /^orbit:p1 (new|join) /.test(m)))
  const txs = new Map()
  // Workers' free plan allows 50 subrequests per run: fetch at most 35 new transactions each time
  // (the rest come from this isolate's cache or the next run).
  let fetched = 0
  for (const s of need) {
    let tx = txCache.get(s.signature)
    if (!tx && fetched < 35) {
      fetched++
      tx = await rpc(env, deps, 'getTransaction', [
        s.signature,
        { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' },
      ]).catch(() => null)
      if (tx) {
        if (txCache.size > 3000) txCache.delete(txCache.keys().next().value)
        txCache.set(s.signature, tx)
      }
    }
    if (tx) txs.set(s.signature, tx)
  }
  return { escrow, escrowAta, rounds: buildRounds(sigs, txs, escrowAta, escrow) }
}

/** Settlement prices already found (per isolate): a round's end price never changes. */
const endPrices = new Map()
/** Rounds whose price lookup just failed: retried after PRICE_RETRY_MS instead of every minute. */
const priceMisses = new Map()
export const PRICE_RETRY_MS = 5 * 60_000

/** Test hook. */
export function resetPriceMemo() {
  endPrices.clear()
  priceMisses.clear()
}

async function cgJson(env, deps, pathWithQuery) {
  const r = await fetchCoinGecko(env, pathWithQuery, deps)
  if (r.status !== 200) throw new Error(`CoinGecko ${r.status}`)
  return JSON.parse(r.body)
}

/**
 * CoinGecko USD price at the round's end: live price if we are within 3 min, else the nearest chart
 * point. Keyed first, keyless when the key is refused (see upstream.mjs). Found prices are kept, and
 * a failed lookup waits PRICE_RETRY_MS, so the every-minute cron does not spend calls on a retry loop.
 */
export async function priceAt(env, deps, coinId, end, nowS) {
  const memoKey = `${coinId}:${end}`
  if (endPrices.has(memoKey)) return endPrices.get(memoKey)
  const nowMs = nowS * 1000
  const missAt = priceMisses.get(memoKey)
  if (missAt !== undefined && nowMs - missAt < PRICE_RETRY_MS) return null
  let px = null
  try {
    if (nowS - end <= 180) {
      const v = (await cgJson(env, deps, `/simple/price?ids=${coinId}&vs_currencies=usd&precision=full`))?.[coinId]?.usd
      if (typeof v === 'number' && v > 0) px = v
    }
    if (px === null) {
      const body = await cgJson(
        env,
        deps,
        `/coins/${coinId}/market_chart/range?vs_currency=usd&from=${end - 900}&to=${end + 900}`,
      )
      const pts = body?.prices ?? []
      if (pts.length) {
        let best = pts[0]
        for (const p of pts) if (Math.abs(p[0] / 1000 - end) < Math.abs(best[0] / 1000 - end)) best = p
        if (typeof best[1] === 'number' && best[1] > 0) px = best[1]
      }
    }
  } catch {
    px = null
  }
  if (px === null) {
    if (priceMisses.size > 500) priceMisses.delete(priceMisses.keys().next().value)
    priceMisses.set(memoKey, nowMs)
    return null
  }
  priceMisses.delete(memoKey)
  if (endPrices.size > 500) endPrices.delete(endPrices.keys().next().value)
  endPrices.set(memoKey, px)
  return px
}

let settling = false
/** Cron: pay every finished, unsettled round. Returns what it did (for logs and tests). */
export async function settleDue(env, deps = {}) {
  if (settling) return []
  settling = true
  try {
    const s = await signer(env.PRED_ESCROW_SECRET)
    if (!s) return []
    const nowS = Math.floor((deps.now ?? Date.now)() / 1000)
    const { escrowAta, rounds } = await loadRounds(env, { ...deps, escrow: s.address })
    const done = []
    for (const r of rounds) {
      if (r.settled || nowS < r.end + 30 || !r.entries.length) continue
      const px = await priceAt(env, deps, r.coingeckoId, r.end, nowS).catch(() => null)
      if (!px) continue
      const d = decide(r, px)
      // m=1: this Worker settles merged rounds as one pot (see buildRounds).
      const memo =
        d.kind === 'refund'
          ? `${PRED_PREFIX} refund id=${r.id} m=1`
          : `${PRED_PREFIX} paid id=${r.id} px=${px} w=${d.payouts.map((p) => p.player).join(',')} m=1`
      const { value } = await rpc(env, deps, 'getLatestBlockhash', [{ commitment: 'confirmed' }])
      const msg = buildPayoutMessage({
        escrow: s.address,
        escrowAta,
        payouts: [...d.payouts, ...d.refunds],
        memo,
        blockhash: value.blockhash,
        coin: r.coin ?? 'usdc',
      })
      const sig = await s.sign(msg)
      const wire = serializeTx(sig, msg)
      const b64 = btoa(String.fromCharCode(...wire))
      const signature = await rpc(env, deps, 'sendTransaction', [
        b64,
        { encoding: 'base64', preflightCommitment: 'confirmed' },
      ])
      done.push({ id: r.id, kind: d.kind, priceUsd: px, signature, payouts: d.payouts.map((p) => p.player) })
    }
    return done
  } finally {
    settling = false
  }
}

/**
 * HTTP: GET /pred/config, GET /pred/rounds?c=<circleId>, GET /pred/round?id=<roundId> (can a stake
 * still enter), GET /pred/round?c=<circleId> (can a new round start), GET /pred/open?c=<id,id,...>.
 */
export async function handlePred(url, env, deps, json) {
  const s = await signer(env.PRED_ESCROW_SECRET).catch(() => null)
  if (url.pathname === '/pred/config') {
    return json(200, {
      enabled: !!s,
      escrow: s?.address ?? null,
      mint: USDC_MINT,
      decimals: USDC_DECIMALS,
      minStakeUsdc: Number(MIN_STAKE_RAW) / 10 ** USDC_DECIMALS,
      coins: {
        sol: { mint: null, decimals: 9, minStake: Number(COINS.sol.min) / 1e9 },
        usdc: { mint: USDC_MINT, decimals: USDC_DECIMALS, minStake: Number(COINS.usdc.min) / 1e6 },
      },
      defaultCoin: 'sol',
      entryMarginS: ENTRY_MARGIN_S,
      assets: ASSETS,
      durationsS: DURATIONS_S,
      onePerCircle: true,
    })
  }
  if (url.pathname === '/pred/round' && !url.searchParams.get('id') && url.searchParams.get('c')) {
    // Asked right before starting a round: a Circle has one open round at a time, so a phone that
    // finds one joins it instead of starting a second pot.
    if (!s) return json(503, { error: 'Prediction rounds are not set up on this server' })
    const c = url.searchParams.get('c') ?? ''
    if (!CIRCLE_RE.test(c)) return json(400, { error: 'Missing circle id' })
    const { rounds } = await loadRounds(env, { ...deps, escrow: s.address })
    const now = Math.floor((deps.now ?? Date.now)() / 1000)
    const open = openRoundOf(rounds, c, now)
    return json(open ? 409 : 200, {
      canStart: !open,
      openRound: open ? publicRound(open, now) : null,
      ...(open ? { error: 'A prediction is already open in this Circle. Join it instead.' } : {}),
    })
  }
  if (url.pathname === '/pred/open') {
    // Open rounds across several Circles in one call (new-round alerts on the phone).
    if (!s) return json(503, { error: 'Prediction rounds are not set up on this server' })
    const ids = [...new Set((url.searchParams.get('c') ?? '').split(',').filter(Boolean))]
    if (!ids.length || ids.length > 50 || !ids.every((c) => CIRCLE_RE.test(c)))
      return json(400, { error: 'Missing circle ids' })
    const { rounds } = await loadRounds(env, { ...deps, escrow: s.address })
    const now = Math.floor((deps.now ?? Date.now)() / 1000)
    const want = new Set(ids)
    return json(200, {
      rounds: rounds
        .filter((r) => want.has(r.circleId) && entryOpen(r, now))
        .sort((a, b) => a.createdAt - b.createdAt)
        .map((r) => publicRound(r, now)),
    })
  }
  if (url.pathname === '/pred/round') {
    // Asked right before a stake: entries close at the cutoff, and a late stake is not entered.
    if (!s) return json(503, { error: 'Prediction rounds are not set up on this server' })
    const id = url.searchParams.get('id') ?? ''
    if (!ID_RE.test(id)) return json(400, { error: 'Missing round id' })
    const { rounds } = await loadRounds(env, { ...deps, escrow: s.address })
    const r = rounds.find((x) => x.id === id)
    if (!r) return json(404, { error: 'Round not found' })
    const now = Math.floor((deps.now ?? Date.now)() / 1000)
    const open = entryOpen(r, now)
    return json(open ? 200 : 409, {
      open,
      round: publicRound(r, now),
      ...(open ? {} : { error: 'Entries for this round are closed' }),
    })
  }
  if (url.pathname === '/pred/rounds') {
    if (!s) return json(503, { error: 'Prediction rounds are not set up on this server' })
    const c = url.searchParams.get('c') ?? ''
    if (!CIRCLE_RE.test(c)) return json(400, { error: 'Missing circle id' })
    const { rounds } = await loadRounds(env, { ...deps, escrow: s.address })
    const now = Math.floor((deps.now ?? Date.now)() / 1000)
    return json(200, {
      escrow: s.address,
      rounds: rounds
        .filter((r) => r.circleId === c)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((r) => publicRound(r, now)),
    })
  }
  return json(404, { error: 'Not found' })
}
