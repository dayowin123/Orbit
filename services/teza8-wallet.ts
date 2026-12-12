/**
 * Teza8 Wallet: a hot wallet kept on this phone, next to Phantom.
 *
 * - Created on the first run after Phantom connects: a 12-word recovery phrase (BIP39) and the
 *   Solana key derived from it (m/44'/501'/0'/0', the same path Phantom uses).
 * - The phrase and the key live only in the Android Keystore through expo-secure-store. They are
 *   never logged, never sent anywhere and never written to AsyncStorage; only the public address is.
 * - Sending from it, showing the backup words and moving funds out each need the fingerprint
 *   (or the phone's PIN) through expo-local-authentication.
 * - Phantom stays the main wallet: Circle payments and prediction stakes go through Phantom (MWA),
 *   and "Top up" moves SOL or USDC from Phantom to the Teza8 Wallet with one Phantom approval.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as LocalAuthentication from 'expo-local-authentication'
import * as SecureStore from 'expo-secure-store'
import { Keypair, PublicKey } from '@solana/web3.js'
import {
  createCloseAccountInstruction,
  createTransferCheckedInstruction,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token'
import { SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSettings } from '@/components/settings-provider'
import { keyFromMnemonic, newMnemonic } from '@/lib/hd-wallet'
import { tokensFor } from '@/lib/tokens'
import { buildTransfer, getConnection, getHoldings, waitForSignature } from './solana'
import { loadPortfolio } from './portfolio'

const SECURE = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }
const K = {
  mnemonic: 'teza8.wallet.mnemonic.v1',
  secret: 'teza8.wallet.secret.v1',
  address: 'teza8.wallet.address.v1',
  backedUp: 'teza8.wallet.backedUp.v1',
  backupShown: 'teza8.wallet.backupShown.v1',
}

export interface Teza8WalletInfo {
  address: string | null
  backedUp: boolean
  /** True once the backup screen has opened by itself (it only does so once). */
  backupShown: boolean
}

export async function loadTeza8Wallet(): Promise<Teza8WalletInfo> {
  const [address, backedUp, backupShown] = await AsyncStorage.multiGet([K.address, K.backedUp, K.backupShown])
  return { address: address[1] || null, backedUp: backedUp[1] === '1', backupShown: backupShown[1] === '1' }
}

const toHex = (u: Uint8Array) => Array.from(u, (b) => b.toString(16).padStart(2, '0')).join('')
const fromHex = (h: string) => Uint8Array.from(h.match(/.{2}/g)!.map((x) => parseInt(x, 16)))

let creating: Promise<string> | null = null

/** Creates the Teza8 Wallet if this phone has none yet. Returns its address. Safe to call often. */
export function ensureTeza8Wallet(): Promise<string> {
  if (creating) return creating
  creating = (async () => {
    const existing = await AsyncStorage.getItem(K.address)
    if (existing && (await SecureStore.getItemAsync(K.secret, SECURE))) return existing
    const words = newMnemonic()
    const key = await keyFromMnemonic(words)
    await SecureStore.setItemAsync(K.mnemonic, words, SECURE)
    await SecureStore.setItemAsync(K.secret, toHex(key.secretKey), SECURE)
    key.secretKey.fill(0)
    await AsyncStorage.multiSet([
      [K.address, key.address],
      [K.backedUp, '0'],
    ])
    return key.address
  })().finally(() => {
    creating = null
  })
  return creating
}

export const markBackedUp = () => AsyncStorage.setItem(K.backedUp, '1')
export const markBackupShown = () => AsyncStorage.setItem(K.backupShown, '1')

export class AuthCancelled extends Error {
  constructor() {
    super('Confirmation cancelled. Nothing was sent.')
    this.name = 'AuthCancelled'
  }
}

/**
 * Asks for the fingerprint, with the phone's PIN, pattern or password as the fallback. A phone with
 * no screen lock at all cannot protect the wallet, so it is refused with a clear message.
 */
export async function confirmWithBiometrics(reason: string): Promise<void> {
  const level = await LocalAuthentication.getEnrolledLevelAsync().catch(() => LocalAuthentication.SecurityLevel.NONE)
  if (level === LocalAuthentication.SecurityLevel.NONE)
    throw new Error('Set a screen lock (fingerprint or PIN) on this phone to use the Teza8 Wallet.')
  const res = await LocalAuthentication.authenticateAsync({
    promptMessage: reason,
    cancelLabel: 'Cancel',
    disableDeviceFallback: false,
  })
  if (!res.success) throw new AuthCancelled()
}

/** Runs `work` with the wallet's key after the fingerprint check; the key bytes are wiped after. */
async function withKey<T>(reason: string, work: (kp: Keypair) => Promise<T>): Promise<T> {
  await confirmWithBiometrics(reason)
  const hex = await SecureStore.getItemAsync(K.secret, SECURE)
  if (!hex) throw new Error('The Teza8 Wallet key is not on this phone.')
  const secret = fromHex(hex)
  try {
    return await work(Keypair.fromSecretKey(secret))
  } finally {
    secret.fill(0)
  }
}

/** The 12 backup words, after the fingerprint check. Shown on screen only; never stored elsewhere. */
export async function revealBackupWords(): Promise<string> {
  await confirmWithBiometrics('Show your Teza8 Wallet backup words')
  const words = await SecureStore.getItemAsync(K.mnemonic, SECURE)
  if (!words) throw new Error('The backup words are not on this phone.')
  return words
}

async function sendSigned(kp: Keypair, ixs: TransactionInstruction[]) {
  const conn = getConnection()
  const { value } = await conn.getLatestBlockhashAndContext()
  const msg = new TransactionMessage({
    payerKey: kp.publicKey,
    recentBlockhash: value.blockhash,
    instructions: ixs,
  }).compileToV0Message()
  const tx = new VersionedTransaction(msg)
  tx.sign([kp])
  const signature = await conn.sendRawTransaction(tx.serialize(), { maxRetries: 3 })
  const state = await waitForSignature(conn, signature, value.lastValidBlockHeight)
  if (state === 'failed') throw new Error('The transaction failed on chain. Nothing was sent.')
  if (state === 'expired') throw new Error('The network did not include the transaction in time. Nothing was sent.')
  return { signature, status: state === 'confirmed' ? ('confirmed' as const) : ('pending' as const) }
}

/**
 * Sends from the Teza8 Wallet, signed on this phone after the fingerprint (no wallet app opens).
 * Same transfer as a Phantom payment: SOL with the System Program, SPL with transferChecked.
 */
export async function sendFromTeza8(req: {
  recipient: string
  mint: string | null
  decimals: number
  amountRaw: bigint
  memo?: string
}) {
  const address = (await loadTeza8Wallet()).address
  if (!address) throw new Error('The Teza8 Wallet is not set up yet.')
  // Build (and check balances) before asking for the fingerprint, so a shortfall is said first.
  const { instructions } = await buildTransfer(getConnection(), { payer: address, ...req })
  return withKey('Confirm to send from your Teza8 Wallet', (kp) => sendSigned(kp, instructions))
}

/**
 * Moves everything back to Phantom: every payable SPL token (closing the emptied token accounts,
 * whose rent comes back), then all remaining SOL. Two transactions, one fingerprint.
 */
export async function moveAllToPhantom(phantom: string): Promise<string[]> {
  const address = (await loadTeza8Wallet()).address
  if (!address) throw new Error('The Teza8 Wallet is not set up yet.')
  const conn = getConnection()
  const owner = new PublicKey(address)
  const dest = new PublicKey(phantom)
  const { tokens } = await getHoldings(conn, address)
  const payable = new Map(
    tokensFor()
      .map((t) => t.networks.mainnet!)
      .filter((d) => d.mint)
      .map((d) => [d.mint as string, d.decimals]),
  )
  return withKey('Confirm to move everything to Phantom', async (kp) => {
    const sigs: string[] = []
    const tokenIxs: TransactionInstruction[] = []
    for (const t of tokens) {
      if (t.program !== 'spl-token' || !payable.has(t.mint)) continue
      const mint = new PublicKey(t.mint)
      const from = getAssociatedTokenAddressSync(mint, owner, true, TOKEN_PROGRAM_ID)
      const to = getAssociatedTokenAddressSync(mint, dest, true, TOKEN_PROGRAM_ID)
      if (BigInt(t.amountRaw) > 0n) {
        tokenIxs.push(
          createAssociatedTokenAccountIdempotentInstruction(owner, to, dest, mint, TOKEN_PROGRAM_ID),
          createTransferCheckedInstruction(
            from,
            mint,
            to,
            owner,
            BigInt(t.amountRaw),
            t.decimals,
            [],
            TOKEN_PROGRAM_ID,
          ),
        )
      }
      tokenIxs.push(createCloseAccountInstruction(from, owner, owner, [], TOKEN_PROGRAM_ID))
    }
    if (tokenIxs.length) sigs.push((await sendSigned(kp, tokenIxs)).signature)
    const lamports = BigInt(await conn.getBalance(owner, 'confirmed'))
    const fee = 5_000n
    if (lamports > fee) {
      sigs.push(
        (
          await sendSigned(kp, [
            SystemProgram.transfer({ fromPubkey: owner, toPubkey: dest, lamports: lamports - fee }),
          ])
        ).signature,
      )
    }
    if (!sigs.length) throw new Error('Your Teza8 Wallet is already empty.')
    return sigs
  })
}

/** Teza8 Wallet address and backup state. */
export function useTeza8Wallet() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['teza8-wallet'], queryFn: loadTeza8Wallet, staleTime: Infinity })
  return {
    ...(q.data ?? { address: null, backedUp: false, backupShown: false }),
    loading: q.isLoading,
    refresh: () => qc.invalidateQueries({ queryKey: ['teza8-wallet'] }),
  }
}

/** Balances of the Teza8 Wallet, priced like the Phantom portfolio. */
export function useTeza8Portfolio() {
  const { address } = useTeza8Wallet()
  const { settings } = useSettings()
  return useQuery({
    queryKey: ['portfolio', 'teza8', address, settings.proxyUrl],
    queryFn: () => loadPortfolio(address!, settings.proxyUrl),
    enabled: !!address,
    refetchInterval: 120_000,
  })
}
