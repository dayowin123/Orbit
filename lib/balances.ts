/**
 * "Money received" alerts (pure, unit-tested). The phone keeps the last seen raw balance of SOL and
 * every SPL token in the connected wallet; when a later check finds a balance higher than before,
 * that increase becomes one notification ("+0.005 SOL just landed 💸"). Any sender counts.
 * No alert on the first check for a wallet, and none for decreases.
 */

/** Raw base-unit balance (string, so large token amounts stay exact) and its decimals. */
export interface RawBalance {
  raw: string
  decimals: number
}

export interface BalanceSnapshot {
  owner: string
  at: number
  /** 'SOL' or the token mint -> balance */
  balances: Record<string, RawBalance>
}

export interface BalanceIncrease {
  key: string
  /** amount received, in whole tokens */
  amount: number
  decimals: number
}

/** SOL keeps 9 decimals; lamports come from getBalance. */
export const SOL_KEY = 'SOL'

function toBig(raw: string): bigint | null {
  try {
    return /^\d+$/.test(raw) ? BigInt(raw) : null
  } catch {
    return null
  }
}

/**
 * Increases from `prev` to `next`. Returns [] when there is no previous snapshot or it belongs to
 * another wallet (first run after connecting). A token that was not held before counts from zero.
 */
export function balanceIncreases(prev: BalanceSnapshot | null, next: BalanceSnapshot): BalanceIncrease[] {
  if (!prev || prev.owner !== next.owner) return []
  const out: BalanceIncrease[] = []
  for (const [key, b] of Object.entries(next.balances)) {
    const now = toBig(b.raw)
    if (now === null) continue
    const before = prev.balances[key] ? toBig(prev.balances[key].raw) : 0n
    if (before === null || now <= before) continue
    const diff = now - before
    const d = 10n ** BigInt(b.decimals)
    out.push({ key, amount: Number(diff / d) + Number(diff % d) / Number(d), decimals: b.decimals })
  }
  // SOL first, then the biggest token amounts
  return out.sort((a, b) => (a.key === SOL_KEY ? -1 : b.key === SOL_KEY ? 1 : 0))
}

/** "0.005", "12.5", "1,250", "0.00001234": enough digits to show a small amount, no float noise. */
export function formatReceived(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '0'
  if (amount >= 1000) return amount.toLocaleString('en-US', { maximumFractionDigits: 2 })
  if (amount >= 1) return String(Number(amount.toFixed(4)))
  // keep 3 significant digits for small amounts
  const digits = Math.min(12, Math.max(2, 2 - Math.floor(Math.log10(amount))))
  return String(Number(amount.toFixed(digits)))
}

/** Notification copy for one increase. `symbol` is the token's ticker (or a short mint). */
export function receivedNotice(inc: BalanceIncrease, symbol: string): { title: string; body: string } {
  return {
    title: `+${formatReceived(inc.amount)} ${symbol} just landed 💸`,
    body: 'Tap to see your holdings.',
  }
}

/** Snapshot from the wallet read (SOL in lamports, tokens as raw base units). Zero balances are kept. */
export function makeSnapshot(
  owner: string,
  lamports: number,
  tokens: { mint: string; amountRaw: string; decimals: number }[],
  at = Date.now(),
): BalanceSnapshot {
  const balances: Record<string, RawBalance> = {
    [SOL_KEY]: { raw: String(Math.max(0, Math.round(lamports))), decimals: 9 },
  }
  for (const t of tokens) {
    const prev = balances[t.mint]
    // a wallet can hold more than one account for a mint: add them up
    const raw = prev ? String((toBig(prev.raw) ?? 0n) + (toBig(t.amountRaw) ?? 0n)) : t.amountRaw
    balances[t.mint] = { raw, decimals: t.decimals }
  }
  return { owner, at, balances }
}
