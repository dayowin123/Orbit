import {
  Connection,
  LAMPORTS_PER_SOL,
  ParsedAccountData,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js'
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID as T22,
  TOKEN_PROGRAM_ID as TKN,
} from '@solana/spl-token'
import { createMemoInstruction } from '@solana/spl-memo'
import { Circle } from '@/lib/circle/types'
import { currentRound, recipientForRound } from '@/lib/circle/rounds'
import { CirclePayment, filterSignaturesByMemo, MinimalParsedTx, parseCirclePayments } from '@/lib/chain/payments'
import { getActiveNetwork, networkConfig, NetworkId, SKR_MINT } from '@/lib/config'
import { findGenesisMints } from '@/lib/genesis'
import { makeRpcFetch } from '@/lib/rpc'

/**
 * Connection options shared by Orbit's reads and the wallet provider, per network: mainnet RPC with
 * a keyless fallback on 429/403/5xx, devnet on the public devnet endpoint. web3.js's own 429 retry
 * is turned off so a rate limit moves straight to the fallback instead of sleeping on the same endpoint.
 */
const configs: Partial<Record<NetworkId, ConnectionConfigFor>> = {}
type ConnectionConfigFor = { commitment: 'confirmed'; disableRetryOnRateLimit: boolean; fetch: typeof fetch }

export function connectionConfig(network: NetworkId = getActiveNetwork()): ConnectionConfigFor {
  return (configs[network] ??= {
    commitment: 'confirmed' as const,
    disableRetryOnRateLimit: true,
    fetch: makeRpcFetch(networkConfig(network).rpcUrls, (url: string, init?: any) =>
      fetch(url, init),
    ) as unknown as typeof fetch,
  })
}

/** Mainnet options (kept for older call sites). */
export const CONNECTION_CONFIG = connectionConfig('mainnet')

const connections: Partial<Record<NetworkId, Connection>> = {}
/** Read connection for a network (defaults to the one Orbit is on). */
export function getConnection(network: NetworkId = getActiveNetwork()): Connection {
  return (connections[network] ??= new Connection(networkConfig(network).rpcUrls[0], connectionConfig(network)))
}

/**
 * Waits for a signature by polling getSignatureStatuses (no websocket, which public RPCs and
 * React Native handle poorly). Returns 'confirmed', 'failed' or 'unknown' (still pending at timeout:
 * the wallet already broadcast it, so it may still land).
 */
export async function waitForSignature(
  conn: Connection,
  signature: string,
  lastValidBlockHeight: number,
  timeoutMs = 75_000,
): Promise<'confirmed' | 'failed' | 'expired' | 'unknown'> {
  const start = Date.now()
  let polls = 0
  while (Date.now() - start < timeoutMs) {
    const st = await conn.getSignatureStatuses([signature]).catch(() => null)
    const v = st?.value?.[0]
    if (v?.err) return 'failed'
    if (v && (v.confirmationStatus === 'confirmed' || v.confirmationStatus === 'finalized')) return 'confirmed'
    if (++polls % 5 === 0) {
      const height = await conn.getBlockHeight('confirmed').catch(() => null)
      if (height !== null && height > lastValidBlockHeight) return 'expired'
    }
    await new Promise((r) => setTimeout(r, 2000))
  }
  return 'unknown'
}

export interface TokenHolding {
  mint: string
  amount: number
  amountRaw: string
  decimals: number
  program: 'spl-token' | 'spl-token-2022'
}

export async function getHoldings(conn: Connection, owner: string) {
  const ownerKey = new PublicKey(owner)
  const [lamports, classic, t22] = await Promise.all([
    conn.getBalance(ownerKey),
    conn.getParsedTokenAccountsByOwner(ownerKey, { programId: TKN }),
    conn.getParsedTokenAccountsByOwner(ownerKey, { programId: T22 }).catch(() => ({ value: [] as any[] })),
  ])
  const tokens: TokenHolding[] = []
  for (const [list, program] of [
    [classic.value, 'spl-token'],
    [t22.value, 'spl-token-2022'],
  ] as const) {
    for (const acc of list) {
      const info = (acc.account.data as ParsedAccountData).parsed?.info
      const ta = info?.tokenAmount
      if (!ta) continue
      tokens.push({
        mint: info.mint,
        amount: Number(ta.uiAmountString ?? ta.uiAmount ?? 0),
        amountRaw: ta.amount,
        decimals: ta.decimals,
        program,
      })
    }
  }
  return { sol: lamports / LAMPORTS_PER_SOL, tokens }
}

/** SGT check on mainnet (the token only exists there): parse each held Token-2022 mint and test its extensions. */
export async function checkGenesis(owner: string): Promise<string[]> {
  const conn = getConnection('mainnet')
  const res = await conn.getParsedTokenAccountsByOwner(new PublicKey(owner), { programId: T22 })
  const held = res.value
    .map((a) => (a.account.data as ParsedAccountData).parsed?.info)
    .filter((i) => i && i.tokenAmount?.decimals === 0 && i.tokenAmount?.amount !== '0')
    .map((i) => ({ mint: i.mint as string, amountRaw: i.tokenAmount.amount as string }))
  if (!held.length) return []
  const infos = await conn.getMultipleParsedAccounts(held.slice(0, 100).map((h) => new PublicKey(h.mint)))
  const byMint: Record<string, any> = {}
  held.slice(0, 100).forEach((h, i) => {
    const acc = infos.value[i]
    byMint[h.mint] = acc ? { owner: acc.owner.toBase58(), data: acc.data } : null
  })
  return findGenesisMints(held, byMint)
}

export async function getMintProgram(conn: Connection, mint: string): Promise<PublicKey> {
  const info = await conn.getAccountInfo(new PublicKey(mint))
  if (!info) throw new Error('Token mint not found on this network')
  if (info.owner.equals(T22)) return T22
  if (info.owner.equals(TKN)) return TKN
  throw new Error('Not an SPL token mint')
}

export function ataFor(owner: string, mint: string, program: PublicKey = TKN): string {
  return getAssociatedTokenAddressSync(new PublicKey(mint), new PublicKey(owner), true, program).toBase58()
}

/** Lamports kept back for fees and rent when paying in native SOL. */
const SOL_FEE_RESERVE = 10_000n

/**
 * Builds a Circle/voice payment ready for Mobile Wallet Adapter to sign:
 * - native SOL (mint null): System Program transfer to the recipient's wallet;
 * - SPL token: create the recipient's associated token account if missing, then transferChecked.
 * Plus an optional memo signed by the payer. `amountRaw` is exact base units from the quote.
 */
export async function buildTransfer(
  conn: Connection,
  args: {
    payer: string
    recipient: string
    mint: string | null
    decimals: number
    amountRaw: bigint
    memo?: string
    /** Extra SOL sent to the recipient wallet alongside the payment (prediction escrow fees). */
    tipLamports?: bigint
  },
) {
  const payer = new PublicKey(args.payer)
  const recipient = new PublicKey(args.recipient)
  const raw = args.amountRaw
  if (raw <= 0n) throw new Error('Amount must be more than zero')
  const ixs: TransactionInstruction[] = []
  if (args.mint === null) {
    const lamports = BigInt(await conn.getBalance(payer))
    if (lamports < raw + SOL_FEE_RESERVE) throw new Error('Not enough SOL for this payment and the network fee')
    // The recipient wallet is a writable account of this instruction, so the payment
    // shows up in getSignaturesForAddress(recipient) for verification.
    ixs.push(SystemProgram.transfer({ fromPubkey: payer, toPubkey: recipient, lamports: raw }))
  } else {
    const program = await getMintProgram(conn, args.mint)
    const mint = new PublicKey(args.mint)
    const source = getAssociatedTokenAddressSync(mint, payer, true, program)
    const dest = getAssociatedTokenAddressSync(mint, recipient, true, program)
    const balance = await conn.getTokenAccountBalance(source).catch(() => null)
    if (!balance || BigInt(balance.value.amount) < raw) throw new Error('Not enough balance for this payment')
    // The idempotent ATA instruction lists the recipient wallet, so SPL payments are
    // also found with getSignaturesForAddress(recipient).
    ixs.push(
      createAssociatedTokenAccountIdempotentInstruction(payer, dest, recipient, mint, program),
      createTransferCheckedInstruction(source, mint, dest, payer, raw, args.decimals, [], program),
    )
  }
  if (args.tipLamports && args.tipLamports > 0n) {
    ixs.push(SystemProgram.transfer({ fromPubkey: payer, toPubkey: recipient, lamports: args.tipLamports }))
  }
  if (args.memo) ixs.push(createMemoInstruction(args.memo, [payer]))
  const { context, value } = await conn.getLatestBlockhashAndContext()
  const message = new TransactionMessage({
    payerKey: payer,
    recentBlockhash: value.blockhash,
    instructions: ixs,
  }).compileToV0Message()
  return { tx: new VersionedTransaction(message), minContextSlot: context.slot, blockhash: value }
}

/**
 * Reads Circle payments from chain: for each round so far, list recent signatures on
 * that round's collector wallet (every Orbit payment, SOL or SPL, touches it), keep
 * those whose memo names this Circle, fetch them parsed and validate the transfer.
 */
export async function fetchCirclePayments(circle: Circle): Promise<CirclePayment[]> {
  const conn = getConnection(circle.network)
  // All registry tokens are owned by the classic SPL Token program (verified, see docs/TOKENS.md).
  const ataOf = (owner: string, mint: string) => ataFor(owner, mint, TKN)
  const info = currentRound(circle)
  const lastRound = info.stage === 'not_started' ? 1 : info.round
  const sigs = new Set<string>()
  for (let r = 1; r <= lastRound; r++) {
    const collector = recipientForRound(circle, r)
    const list = await conn.getSignaturesForAddress(new PublicKey(collector), { limit: 500 }).catch(() => [])
    for (const s of filterSignaturesByMemo(list, circle.id)) sigs.add(s.signature)
  }
  if (!sigs.size) return []
  const all = [...sigs]
  const txs: (MinimalParsedTx | null)[] = []
  for (let i = 0; i < all.length; i += 50) {
    const batch = await conn.getParsedTransactions(all.slice(i, i + 50), { maxSupportedTransactionVersion: 0 })
    txs.push(...(batch as unknown as (MinimalParsedTx | null)[]))
  }
  return parseCirclePayments(txs, circle, ataOf)
}

/** Test network only: 1 free devnet SOL from the public faucet RPC, confirmed before returning. */
export async function requestTestSol(owner: string, sol = 1): Promise<string> {
  if (getActiveNetwork() !== 'devnet') throw new Error('Free test SOL is only available on the Test network')
  const conn = getConnection('devnet')
  const signature = await conn.requestAirdrop(new PublicKey(owner), Math.round(sol * LAMPORTS_PER_SOL))
  const { lastValidBlockHeight } = await conn.getLatestBlockhash()
  const state = await waitForSignature(conn, signature, lastValidBlockHeight, 60_000)
  if (state === 'failed' || state === 'expired') throw new Error('The airdrop did not land. Try again in a minute.')
  return signature
}

export { SKR_MINT }
