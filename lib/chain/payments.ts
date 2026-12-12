import { parseMemoFor } from '../memo'
import { amountForRound, payersForRound, recipientForRound, totalRounds } from '../circle/rounds'
import { Circle } from '../circle/types'
import { amountForUsd } from '../quote'
import { getPayToken, isPayable, PayTokenSymbol } from '../tokens'

/** The subset of a jsonParsed transaction Teza8 reads. Compatible with web3.js ParsedTransactionWithMeta. */
export interface ParsedIx {
  program?: string
  programId?: { toString(): string } | string
  parsed?: unknown
}
export interface MinimalParsedTx {
  blockTime?: number | null
  meta?: { err: unknown; innerInstructions?: { instructions: ParsedIx[] }[] | null } | null
  transaction: {
    signatures: string[]
    message: { instructions: ParsedIx[] }
  }
}

/** One verified contribution: what was sent, and the dollar value credited to the pot at payment time. */
export interface CirclePayment {
  round: number
  payer: string
  recipient: string
  token: PayTokenSymbol
  /** SPL mint, or null for native SOL. */
  mint: string | null
  amountRaw: bigint
  decimals: number
  /** Dollar value credited to the pot (the share, from the memo, verified against amount × price). */
  usdValue: number
  /** CoinGecko USD price the payer's quote used. */
  priceUsd: number
  /** Quote time in ms. */
  quotedAt: number
  signature: string
  blockTime: number | null
}

/** A quote must land on chain within this many seconds (60 s quote + wallet + blockhash lifetime, generous). */
export const MAX_QUOTE_AGE_S = 600
/** Allowed clock skew when the quote time is after the block time. */
export const MAX_QUOTE_SKEW_S = 120

const MEMO_PROGRAMS = new Set([
  'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr',
  'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo',
])

function programIdOf(ix: ParsedIx): string {
  return typeof ix.programId === 'string' ? ix.programId : (ix.programId?.toString() ?? '')
}

function memoOf(ixs: ParsedIx[]): string | null {
  for (const ix of ixs) {
    if (ix.program === 'spl-memo' || MEMO_PROGRAMS.has(programIdOf(ix))) {
      if (typeof ix.parsed === 'string') return ix.parsed
    }
  }
  return null
}

interface TransferInfo {
  kind: 'sol' | 'spl'
  destination: string
  authority: string
  mint?: string
  amountRaw: bigint
}

function transfersOf(ixs: ParsedIx[]): TransferInfo[] {
  const out: TransferInfo[] = []
  for (const ix of ixs) {
    if (!ix.parsed || typeof ix.parsed !== 'object') continue
    const p = ix.parsed as { type?: string; info?: Record<string, any> }
    const info = p.info ?? {}
    if (ix.program === 'system') {
      if (p.type === 'transfer' && info.lamports !== undefined && info.source && info.destination)
        out.push({
          kind: 'sol',
          destination: info.destination,
          authority: info.source,
          amountRaw: BigInt(info.lamports),
        })
      continue
    }
    if (ix.program !== 'spl-token') continue
    const authority = info.authority ?? info.multisigAuthority
    if (p.type === 'transferChecked' && info.tokenAmount?.amount) {
      out.push({
        kind: 'spl',
        destination: info.destination,
        authority,
        mint: info.mint,
        amountRaw: BigInt(info.tokenAmount.amount),
      })
    } else if (p.type === 'transfer' && info.amount) {
      out.push({ kind: 'spl', destination: info.destination, authority, amountRaw: BigInt(info.amount) })
    }
  }
  return out
}

/**
 * Extracts valid Circle contributions from parsed transactions.
 * A contribution counts when:
 * - the tx succeeded and carries an `orbit:v2` memo for this Circle and a valid round;
 * - the memo's member owes that round and signed the transfer;
 * - the memo's token is payable on the Circle's network and the transfer moves that token
 *   (native SOL to the collector's wallet, or the registry mint into the collector's token account);
 * - the memo credits at least the Circle share, and amount × memo price covers that credit
 *   (same rounding as the quote, so an honest quote always passes);
 * - the quote time is within MAX_QUOTE_AGE_S of the block time (no replaying an old, cheaper price).
 * Duplicate payments for the same (round, payer) keep the earliest.
 */
export function parseCirclePayments(
  txs: (MinimalParsedTx | null | undefined)[],
  circle: Circle,
  ataOf: (owner: string, mint: string) => string,
): CirclePayment[] {
  const n = totalRounds(circle)
  const best = new Map<string, CirclePayment>()
  for (const tx of txs) {
    if (!tx || !tx.meta || tx.meta.err) continue
    const top = tx.transaction.message.instructions
    const inner = (tx.meta.innerInstructions ?? []).flatMap((g) => g.instructions)
    const memo = parseMemoFor(memoOf(top), circle.id)
    if (!memo || memo.round < 1 || memo.round > n) continue
    const recipient = recipientForRound(circle, memo.round)
    if (!payersForRound(circle, memo.round).includes(memo.member)) continue
    if (!isPayable(memo.token, circle.network)) continue
    if (memo.usd + 0.005 < amountForRound(circle, memo.round)) continue
    const blockTime = tx.blockTime ?? null
    if (blockTime !== null && (blockTime - memo.ts > MAX_QUOTE_AGE_S || memo.ts - blockTime > MAX_QUOTE_SKEW_S))
      continue
    const token = getPayToken(memo.token)!
    const dep = token.networks[circle.network]!
    const required = amountForUsd(memo.usd, memo.priceUsd, dep.decimals, 0)
    const destination = dep.mint === null ? recipient : ataOf(recipient, dep.mint)
    for (const t of [...transfersOf(top), ...transfersOf(inner)]) {
      if (t.kind !== (dep.mint === null ? 'sol' : 'spl')) continue
      if (t.destination !== destination) continue
      if (t.mint && t.mint !== dep.mint) continue
      if (t.authority !== memo.member) continue
      if (t.amountRaw < required) continue
      const payment: CirclePayment = {
        round: memo.round,
        payer: memo.member,
        recipient,
        token: memo.token,
        mint: dep.mint,
        amountRaw: t.amountRaw,
        decimals: dep.decimals,
        usdValue: memo.usd,
        priceUsd: memo.priceUsd,
        quotedAt: memo.ts * 1000,
        signature: tx.transaction.signatures[0],
        blockTime,
      }
      const key = `${memo.round}:${memo.member}`
      const prev = best.get(key)
      if (!prev || (payment.blockTime ?? Infinity) < (prev.blockTime ?? Infinity)) best.set(key, payment)
      break
    }
  }
  return [...best.values()].sort((a, b) => a.round - b.round || (a.blockTime ?? 0) - (b.blockTime ?? 0))
}

export interface RoundStatus {
  round: number
  recipient: string
  paid: CirclePayment[]
  unpaid: string[]
  complete: boolean
}

export function roundStatus(circle: Circle, payments: CirclePayment[], round: number): RoundStatus {
  const owed = payersForRound(circle, round)
  const paid = payments.filter((p) => p.round === round)
  const paidSet = new Set(paid.map((p) => p.payer))
  const unpaid = owed.filter((m) => !paidSet.has(m))
  return { round, recipient: recipientForRound(circle, round), paid, unpaid, complete: unpaid.length === 0 }
}

/** Signatures whose RPC memo field already mentions this Circle (cheap pre-filter before fetching txs). */
export function filterSignaturesByMemo<T extends { signature: string; memo?: string | null; err?: unknown }>(
  sigs: T[],
  circleId: string,
): T[] {
  return sigs.filter((s) => !s.err && parseMemoFor(s.memo ?? null, circleId) !== null)
}
