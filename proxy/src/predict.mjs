/**
 * Orbit prediction rounds: friends in a Circle stake USDC on where SOL or BTC will be at a set time.
 * The closest guess takes the whole pot. No database: every round and stake is a memo'd USDC transfer
 * to the Orbit escrow wallet, so the chain is the ledger. A cron on this Worker reads the escrow's
 * history, prices each finished round with CoinGecko, and pays the winner from the escrow.
 *
 * Memos (one line each, readable on any explorer):
 *   orbit:p1 new id=<id> c=<circleId> a=<sol|btc> lock=<unix> end=<unix> g=<guessUsd>   (creates + first stake)
 *   orbit:p1 join id=<id> g=<guessUsd>                                                  (a stake)
 *   orbit:p1 paid id=<id> px=<priceUsd> w=<wallet,...>                                  (escrow paid the winner)
 *   orbit:p1 refund id=<id>                                                             (one player: stake returned)
 *
 * Rules: stakes count only if they land on chain before `lock` (halfway through the round), are at
 * least MIN_STAKE_RAW USDC, and are the wallet's first entry. Ties split the pot evenly.
 * The escrow's private key lives only in the Worker secret PRED_ESCROW_SECRET (never in the app).
 * Zero dependencies: Solana transactions are built and signed here with WebCrypto Ed25519.
 */

export const PRED_PREFIX = 'orbit:p1'
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
export const USDC_DECIMALS = 6
export const MIN_STAKE_RAW = 100_000n // 0.10 USDC
export const MAX_STAKE_RAW = 10_000_000_000n // 10,000 USDC
export const ASSETS = { sol: 'solana', btc: 'bitcoin' }
export const MAX_ROUND_S = 7 * 86_400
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
    return { kind: 'new', id, circleId: c, asset: a, lock: L, end: E, guess: Number(g) }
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
    }
  }
  if ((kv = kvOf(text, 'refund'))) {
    if (!ID_RE.test(kv.id ?? '')) return null
    return { kind: 'refund', id: kv.id }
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
 * The USDC stake in a parsed tx: a transferChecked/transfer of USDC into the escrow's USDC account,
 * signed by the player. Returns { player, source, amountRaw } or null.
 */
export function stakeOf(tx, escrowAta) {
  if (!tx || tx.meta?.err) return null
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
 */
export function buildRounds(sigs, txs, escrowAta) {
  const rounds = new Map()
  const chronological = [...sigs].filter((s) => !s.err).reverse()
  for (const s of chronological) {
    for (const text of memosOf(s.memo)) {
      const m = parsePredMemo(text)
      if (!m) continue
      if (m.kind === 'paid' || m.kind === 'refund') {
        const r = rounds.get(m.id)
        if (r) {
          r.settled = { kind: m.kind, priceUsd: m.priceUsd ?? null, winners: m.winners ?? [], signature: s.signature }
        }
        continue
      }
      const tx = txs.get(s.signature)
      const stake = stakeOf(tx, escrowAta)
      const at = s.blockTime ?? tx?.blockTime ?? null
      if (!stake || at == null) continue
      if (m.kind === 'new') {
        if (rounds.has(m.id)) continue
        if (m.end - at > MAX_ROUND_S || m.lock <= at) continue
        rounds.set(m.id, {
          id: m.id,
          circleId: m.circleId,
          asset: m.asset,
          coingeckoId: ASSETS[m.asset],
          createdAt: at,
          lock: m.lock,
          end: m.end,
          entries: [],
          settled: null,
        })
      }
      const r = rounds.get(m.id)
      if (!r || at > r.lock) continue
      if (stake.amountRaw < MIN_STAKE_RAW || stake.amountRaw > MAX_STAKE_RAW) continue
      if (r.entries.some((e) => e.player === stake.player)) continue
      r.entries.push({
        player: stake.player,
        source: stake.source,
        guess: m.guess,
        amountRaw: stake.amountRaw,
        signature: s.signature,
        at,
      })
    }
  }
  return [...rounds.values()]
}

/** Closest guess wins; ties split evenly (remainder to the earliest winner). Pure. */
export function decide(round, priceUsd) {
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
  const pot = r.entries.reduce((a, e) => a + e.amountRaw, 0n)
  const status = r.settled ? 'settled' : now < r.lock ? 'open' : now < r.end ? 'locked' : 'settling'
  return {
    id: r.id,
    circleId: r.circleId,
    asset: r.asset,
    coingeckoId: r.coingeckoId,
    createdAt: r.createdAt,
    lock: r.lock,
    end: r.end,
    status,
    potUsdc: Number(pot) / 10 ** USDC_DECIMALS,
    entries: r.entries.map((e) => ({
      player: e.player,
      guess: e.guess,
      stakeUsdc: Number(e.amountRaw) / 10 ** USDC_DECIMALS,
      signature: e.signature,
    })),
    settled: r.settled,
  }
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
export function buildPayoutMessage({ escrow, escrowAta, payouts, memo, blockhash }) {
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
  return { escrow, escrowAta, rounds: buildRounds(sigs, txs, escrowAta) }
}

/** CoinGecko USD price at the round's end: live price if we are within 3 min, else the nearest chart point. */
export async function priceAt(env, deps, coinId, end, nowS) {
  const plan = String(env.COINGECKO_PLAN || 'demo').toLowerCase()
  const key = String(env.COINGECKO_API_KEY || '').trim()
  const base = plan === 'pro' ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3'
  const headers = {
    accept: 'application/json',
    ...(key ? { [plan === 'pro' ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key']: key } : {}),
  }
  const f = deps.fetch ?? fetch
  if (nowS - end <= 180) {
    const r = await f(`${base}/simple/price?ids=${coinId}&vs_currencies=usd&precision=full`, { headers })
    const v = (await r.json())?.[coinId]?.usd
    if (typeof v === 'number' && v > 0) return v
  }
  const r = await f(`${base}/coins/${coinId}/market_chart/range?vs_currency=usd&from=${end - 900}&to=${end + 900}`, {
    headers,
  })
  const pts = (await r.json())?.prices ?? []
  if (!pts.length) return null
  let best = pts[0]
  for (const p of pts) if (Math.abs(p[0] / 1000 - end) < Math.abs(best[0] / 1000 - end)) best = p
  return best[1]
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
      const memo =
        d.kind === 'refund'
          ? `${PRED_PREFIX} refund id=${r.id}`
          : `${PRED_PREFIX} paid id=${r.id} px=${px} w=${d.payouts.map((p) => p.player).join(',')}`
      const { value } = await rpc(env, deps, 'getLatestBlockhash', [{ commitment: 'confirmed' }])
      const msg = buildPayoutMessage({
        escrow: s.address,
        escrowAta,
        payouts: d.payouts,
        memo,
        blockhash: value.blockhash,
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

/** HTTP: GET /pred/config, GET /pred/rounds?c=<circleId>. */
export async function handlePred(url, env, deps, json) {
  const s = await signer(env.PRED_ESCROW_SECRET).catch(() => null)
  if (url.pathname === '/pred/config') {
    return json(200, {
      enabled: !!s,
      escrow: s?.address ?? null,
      mint: USDC_MINT,
      decimals: USDC_DECIMALS,
      minStakeUsdc: Number(MIN_STAKE_RAW) / 10 ** USDC_DECIMALS,
      assets: ASSETS,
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
