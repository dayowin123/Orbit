/**
 * Teza8 contribution memo (v2). One line, readable on any explorer:
 *
 *   orbit:v2 c=<circleId> r=<round> m=<member> usd=<share> tok=<symbol> px=<priceUsd> ts=<unixSeconds>
 *
 * - c / r      Circle id and round being paid
 * - m          paying member's wallet (must match the transfer's signer)
 * - usd        dollar value credited to the pot (the Circle share, e.g. 20.00)
 * - tok        registry symbol of the token sent (USDC, USDT, SOL, cbBTC, whETH)
 * - px         CoinGecko USD price per token used for the quote
 * - ts         when the quote was made (unix seconds)
 *
 * The ledger trusts nothing in the memo on its own: lib/chain/payments.ts checks the
 * signer, the recipient, the mint and that amount × px covers usd, and the app
 * cross-checks px against CoinGecko's price history for that time.
 */
import { isValidAddress } from './address'
import { isPayTokenSymbol, PayTokenSymbol } from './tokens'
import { priceToString } from './quote'

export const MEMO_PREFIX = 'orbit:v2'
const CIRCLE_ID_RE = /^[a-z0-9]{6,16}$/

export interface ContributionMemo {
  circleId: string
  round: number
  member: string
  usd: number
  token: PayTokenSymbol
  priceUsd: number
  /** Quote time, unix seconds. */
  ts: number
}

export function formatUsdField(usd: number): string {
  return usd.toFixed(2)
}

export function buildMemo(m: ContributionMemo): string {
  if (!CIRCLE_ID_RE.test(m.circleId)) throw new Error('Invalid circle id')
  if (!Number.isInteger(m.round) || m.round < 1 || m.round > 999) throw new Error('Invalid round')
  if (!isValidAddress(m.member)) throw new Error('Invalid member address')
  if (!(m.usd > 0) || m.usd > 1_000_000) throw new Error('Invalid USD value')
  if (!isPayTokenSymbol(m.token)) throw new Error('Unsupported token')
  if (!(m.priceUsd > 0) || !Number.isFinite(m.priceUsd)) throw new Error('Invalid price')
  if (!Number.isInteger(m.ts) || m.ts <= 0) throw new Error('Invalid timestamp')
  return [
    MEMO_PREFIX,
    `c=${m.circleId}`,
    `r=${m.round}`,
    `m=${m.member}`,
    `usd=${formatUsdField(m.usd)}`,
    `tok=${m.token}`,
    `px=${priceToString(m.priceUsd)}`,
    `ts=${m.ts}`,
  ].join(' ')
}

function parseOne(text: string): ContributionMemo | null {
  const parts = text.trim().split(/\s+/)
  if (parts[0] !== MEMO_PREFIX) return null
  const kv: Record<string, string> = {}
  for (const p of parts.slice(1)) {
    const i = p.indexOf('=')
    if (i <= 0) return null
    kv[p.slice(0, i)] = p.slice(i + 1)
  }
  const { c, r, m, usd, tok, px, ts } = kv
  if (!c || !CIRCLE_ID_RE.test(c)) return null
  if (!r || !/^\d{1,3}$/.test(r) || Number(r) < 1) return null
  if (!m || !isValidAddress(m)) return null
  if (!usd || !/^\d+(\.\d{1,2})?$/.test(usd) || !(Number(usd) > 0)) return null
  if (!isPayTokenSymbol(tok)) return null
  if (!px || !/^\d+(\.\d+)?$/.test(px) || !(Number(px) > 0)) return null
  if (!ts || !/^\d{1,12}$/.test(ts)) return null
  return {
    circleId: c,
    round: Number(r),
    member: m,
    usd: Number(usd),
    token: tok,
    priceUsd: Number(px),
    ts: Number(ts),
  }
}

/**
 * Parses a memo string. RPC `getSignaturesForAddress` returns memos as
 * "[<len>] <text>" and joins several memos with "; ", so both are handled.
 */
export function parseMemo(raw: string | null | undefined): ContributionMemo | null {
  if (!raw) return null
  for (const piece of raw.split(/;\s*/)) {
    const parsed = parseOne(piece.replace(/^\s*\[\d+\]\s*/, ''))
    if (parsed) return parsed
  }
  return null
}

export function parseMemoFor(raw: string | null | undefined, circleId: string): ContributionMemo | null {
  const p = parseMemo(raw)
  return p && p.circleId === circleId ? p : null
}
