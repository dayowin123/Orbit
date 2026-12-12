/**
 * Activity (pure, unit-tested): turns a parsed Solana transaction into one row for the Profile's
 * Activity list, from the point of view of one of the user's wallets (Teza8 Wallet or Phantom).
 * Amounts come from balance changes (pre/post balances), which is exact for SOL and SPL tokens and
 * does not depend on which program moved them; the memo says what it was (Circle payment, stake).
 */
import { PRED_PREFIX } from './predict'
import { MEMO_PREFIX, parseMemo } from './memo'

export type ActivityWallet = 'teza8' | 'phantom'
export type ActivityKind = 'sent' | 'received' | 'circle' | 'stake' | 'payout' | 'topup' | 'moved' | 'other'
export type ActivityFilter = 'all' | 'sent' | 'received' | 'circles'

export interface ActivityItem {
  signature: string
  wallet: ActivityWallet
  /** The wallet address this row is about. */
  owner: string
  kind: ActivityKind
  direction: 'out' | 'in' | 'self'
  /** Coin symbol (SOL, USDC, ...) or a short mint. */
  symbol: string
  coinId: string | null
  /** Amount in whole coins, always positive. */
  amount: number
  /** The other side (address), when one is clear. */
  counterpart: string | null
  /** Circle id from a Circle payment memo. */
  circleId: string | null
  /** Unix seconds, or null when the chain did not say. */
  time: number | null
  status: 'confirmed' | 'failed'
  /** Network fee paid by this wallet, in SOL. */
  feeSol: number
}

/** Mint -> symbol and CoinGecko id, for naming token rows. */
export type MintInfo = Record<string, { symbol: string; id: string }>

interface ParsedKey {
  pubkey: { toString(): string } | string
  signer?: boolean
}
interface TokenBal {
  accountIndex: number
  mint: string
  owner?: string
  uiTokenAmount: { amount: string; decimals: number }
}
export interface ActivityTx {
  blockTime?: number | null
  meta: {
    err: unknown
    fee: number
    preBalances: number[]
    postBalances: number[]
    preTokenBalances?: TokenBal[] | null
    postTokenBalances?: TokenBal[] | null
    logMessages?: string[] | null
  } | null
  transaction: {
    signatures: string[]
    message: { accountKeys: ParsedKey[]; instructions: { program?: string; parsed?: unknown; programId?: unknown }[] }
  }
}

const keyStr = (k: ParsedKey) => (typeof k.pubkey === 'string' ? k.pubkey : k.pubkey.toString())

function memoText(tx: ActivityTx): string {
  const out: string[] = []
  for (const ix of tx.transaction.message.instructions) {
    if ((ix.program === 'spl-memo' || String(ix.programId ?? '').startsWith('Memo')) && typeof ix.parsed === 'string')
      out.push(ix.parsed)
  }
  return out.join('; ')
}

/** Token balance changes per owner and mint, in base units. */
function tokenDeltas(tx: ActivityTx): Map<string, { owner: string; mint: string; delta: bigint; decimals: number }> {
  const m = new Map<string, { owner: string; mint: string; delta: bigint; decimals: number }>()
  const add = (b: TokenBal, sign: 1n | -1n) => {
    if (!b.owner) return
    const k = `${b.owner}|${b.mint}`
    const cur = m.get(k) ?? { owner: b.owner, mint: b.mint, delta: 0n, decimals: b.uiTokenAmount.decimals }
    cur.delta += sign * BigInt(b.uiTokenAmount.amount || '0')
    m.set(k, cur)
  }
  for (const b of tx.meta?.postTokenBalances ?? []) add(b, 1n)
  for (const b of tx.meta?.preTokenBalances ?? []) add(b, -1n)
  return m
}

/** Small SOL movements next to a token transfer (fees, rent, a stake's fee tip) are not the payment. */
const SOL_DUST_LAMPORTS = 3_000_000n

export function parseActivity(
  tx: ActivityTx | null | undefined,
  owner: string,
  wallet: ActivityWallet,
  ctx: { mints: MintInfo; otherWallet?: string | null },
): ActivityItem | null {
  if (!tx || !tx.meta) return null
  const keys = tx.transaction.message.accountKeys.map(keyStr)
  const idx = keys.indexOf(owner)
  const feePayer = keys[0]
  const fee = BigInt(tx.meta.fee ?? 0)
  const failed = !!tx.meta.err
  let solDelta = 0n
  if (idx >= 0) solDelta = BigInt(tx.meta.postBalances[idx] ?? 0) - BigInt(tx.meta.preBalances[idx] ?? 0)
  const paidFee = feePayer === owner ? fee : 0n
  const solMoved = solDelta + paidFee // what moved besides this wallet's own fee
  const tokens = [...tokenDeltas(tx).values()]
  const mine = tokens.filter((t) => t.owner === owner && t.delta !== 0n)
  const memo = memoText(tx)
  const circle = memo.includes(MEMO_PREFIX) ? parseMemo(memo) : null
  const pred = memo.includes(PRED_PREFIX) ? memo : null

  let symbol = 'SOL'
  let coinId: string | null = 'solana'
  let raw = solMoved
  let decimals = 9
  let counterpart = null as string | null
  const mag = (x: bigint) => (x < 0n ? -x : x)
  const token = [...mine].sort((a, b) => (mag(b.delta) > mag(a.delta) ? 1 : mag(b.delta) < mag(a.delta) ? -1 : 0))[0]
  if (token && (solMoved < 0n ? -solMoved : solMoved) <= SOL_DUST_LAMPORTS) {
    const info = ctx.mints[token.mint]
    symbol = info?.symbol ?? `${token.mint.slice(0, 4)}…`
    coinId = info?.id ?? null
    raw = token.delta
    decimals = token.decimals
    const other = tokens.find((t) => t.mint === token.mint && t.owner !== owner && t.delta < 0n !== token.delta < 0n)
    counterpart = other?.owner ?? null
  } else if (idx >= 0) {
    // SOL: the account whose balance moved the opposite way the most.
    let best = 0n
    for (let i = 0; i < keys.length; i++) {
      if (i === idx) continue
      const d = BigInt(tx.meta.postBalances[i] ?? 0) - BigInt(tx.meta.preBalances[i] ?? 0)
      const opposite = solMoved < 0n ? d > 0n : d < 0n
      if (opposite && mag(d) > best) {
        best = mag(d)
        counterpart = keys[i]
      }
    }
  }
  if (raw === 0n && !failed && paidFee === 0n) return null
  const direction: ActivityItem['direction'] = raw < 0n ? 'out' : raw > 0n ? 'in' : 'self'
  const abs = raw < 0n ? -raw : raw
  const amount = Number(abs) / 10 ** decimals
  let kind: ActivityKind = direction === 'out' ? 'sent' : direction === 'in' ? 'received' : 'other'
  if (circle) kind = 'circle'
  else if (pred && /orbit:p1 (paid|refund)/.test(pred)) kind = 'payout'
  else if (pred) kind = 'stake'
  else if (ctx.otherWallet && counterpart === ctx.otherWallet)
    kind =
      wallet === 'teza8' && direction === 'in'
        ? 'topup'
        : wallet === 'phantom' && direction === 'out'
          ? 'topup'
          : 'moved'
  return {
    signature: tx.transaction.signatures[0],
    wallet,
    owner,
    kind,
    direction,
    symbol,
    coinId,
    amount,
    counterpart,
    circleId: circle?.circleId ?? null,
    time: tx.blockTime ?? null,
    status: failed ? 'failed' : 'confirmed',
    feeSol: Number(paidFee) / 1e9,
  }
}

/** Rows for a filter chip. */
export function filterActivity(items: ActivityItem[], f: ActivityFilter): ActivityItem[] {
  if (f === 'all') return items
  if (f === 'circles') return items.filter((i) => i.kind === 'circle')
  if (f === 'sent') return items.filter((i) => i.direction === 'out' && i.kind !== 'circle')
  return items.filter((i) => i.direction === 'in' && i.kind !== 'circle')
}

/** Merges pages from both wallets, newest first, one row per (signature, wallet). */
export function mergeActivity(lists: ActivityItem[][]): ActivityItem[] {
  const seen = new Set<string>()
  const out: ActivityItem[] = []
  for (const it of lists.flat()) {
    const k = `${it.signature}|${it.wallet}`
    if (seen.has(k)) continue
    seen.add(k)
    out.push(it)
  }
  return out.sort((a, b) => (b.time ?? Infinity) - (a.time ?? Infinity))
}

/** Title for a row: "Sent to Sam", "Circle payment", "Top up from Phantom". */
export function activityTitle(i: ActivityItem, nameOf: (a: string) => string | null): string {
  const who = i.counterpart ? (nameOf(i.counterpart) ?? short(i.counterpart)) : null
  switch (i.kind) {
    case 'circle':
      return i.direction === 'in'
        ? `Circle payout${who ? ` from ${who}` : ''}`
        : `Circle payment${who ? ` to ${who}` : ''}`
    case 'stake':
      return 'Prediction stake'
    case 'payout':
      return 'Prediction payout'
    case 'topup':
      return i.wallet === 'teza8' ? 'Top up from Phantom' : 'Top up to Teza8 Wallet'
    case 'moved':
      return i.wallet === 'teza8' ? 'Moved to Phantom' : 'From Teza8 Wallet'
    case 'sent':
      return who ? `Sent to ${who}` : 'Sent'
    case 'received':
      return who ? `Received from ${who}` : 'Received'
    default:
      return i.status === 'failed' ? 'Failed transaction' : 'Network fee'
  }
}

export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`

/** "Today 14:05", "Yesterday", "Dec 3" in the phone's time zone. */
export function activityTime(t: number | null, now: Date = new Date()): string {
  if (!t) return 'Pending'
  const d = new Date(t * 1000)
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(now) - day(d)) / 86_400_000)
  const hm = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  if (diff === 0) return `Today ${hm}`
  if (diff === 1) return `Yesterday ${hm}`
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
