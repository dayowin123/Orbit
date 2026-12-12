/**
 * Teza8 Wallet keys (pure, unit-tested). A BIP39 12-word recovery phrase, turned into a Solana
 * key with SLIP-0010 Ed25519 derivation on m/44'/501'/0'/0' (the path Phantom and Solflare use, so
 * the same words open the same wallet there). Pure JavaScript: @scure/bip39 for the words and
 * @noble/hashes for HMAC-SHA512. Nothing here stores or logs a secret.
 */
import { generateMnemonic, mnemonicToSeed, mnemonicToSeedSync, validateMnemonic } from '@scure/bip39'
import { wordlist } from '@scure/bip39/wordlists/english'
import { hmac } from '@noble/hashes/hmac'
import { sha512 } from '@noble/hashes/sha512'
import { ed25519 } from '@noble/curves/ed25519'
import { base58Encode } from './base58'

export const SOLANA_PATH = "m/44'/501'/0'/0'"
const HARDENED = 0x80000000

/** New 12-word phrase (128 bits of entropy from the platform's secure random source). */
export function newMnemonic(): string {
  return generateMnemonic(wordlist, 128)
}

/** Normalises what someone typed: lower case, single spaces. */
export function normalizeMnemonic(words: string): string {
  return words.trim().toLowerCase().split(/\s+/).join(' ')
}

export function isValidMnemonic(words: string): boolean {
  return validateMnemonic(normalizeMnemonic(words), wordlist)
}

function parsePath(path: string): number[] {
  if (!/^m(\/\d+')+$/.test(path)) throw new Error("Only hardened paths like m/44'/501'/0'/0' are supported")
  return path
    .split('/')
    .slice(1)
    .map((p) => Number(p.slice(0, -1)) + HARDENED)
}

/** SLIP-0010 Ed25519: the 32-byte private key (seed for the keypair) at a hardened path. */
export function deriveEd25519(seed: Uint8Array, path: string): { key: Uint8Array; chainCode: Uint8Array } {
  let I = hmac(sha512, new TextEncoder().encode('ed25519 seed'), seed)
  let key = I.slice(0, 32)
  let chainCode = I.slice(32)
  for (const index of parsePath(path)) {
    const data = new Uint8Array(37)
    data[0] = 0
    data.set(key, 1)
    data[33] = (index >>> 24) & 0xff
    data[34] = (index >>> 16) & 0xff
    data[35] = (index >>> 8) & 0xff
    data[36] = index & 0xff
    I = hmac(sha512, chainCode, data)
    key = I.slice(0, 32)
    chainCode = I.slice(32)
  }
  return { key, chainCode }
}

export interface DerivedKey {
  /** 32-byte Ed25519 private seed (Keypair.fromSeed). */
  seed: Uint8Array
  /** 64-byte Solana secret key: seed followed by the public key (Keypair.fromSecretKey). */
  secretKey: Uint8Array
  /** Base58 wallet address. */
  address: string
}

export function keyFromSeed(seed32: Uint8Array): DerivedKey {
  const pub = ed25519.getPublicKey(seed32)
  const secretKey = new Uint8Array(64)
  secretKey.set(seed32, 0)
  secretKey.set(pub, 32)
  return { seed: seed32, secretKey, address: base58Encode(pub) }
}

/** Key for a recovery phrase (sync: tests and small tools; the app uses the async version). */
export function keyFromMnemonicSync(words: string, path = SOLANA_PATH): DerivedKey {
  const seed = mnemonicToSeedSync(normalizeMnemonic(words))
  return keyFromSeed(deriveEd25519(seed, path).key)
}

/** Key for a recovery phrase without blocking the screen (PBKDF2 runs in small steps). */
export async function keyFromMnemonic(words: string, path = SOLANA_PATH): Promise<DerivedKey> {
  const seed = await mnemonicToSeed(normalizeMnemonic(words))
  return keyFromSeed(deriveEd25519(seed, path).key)
}

/** Splits a phrase into numbered words for the backup screen. */
export function backupWords(words: string): { n: number; word: string }[] {
  return normalizeMnemonic(words)
    .split(' ')
    .map((word, i) => ({ n: i + 1, word }))
}

/** Picks positions to ask back on the backup check ("Which is word 3?"). */
export function quizPositions(count: number, total = 12, rand: () => number = Math.random): number[] {
  const all = Array.from({ length: total }, (_, i) => i + 1)
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[all[i], all[j]] = [all[j], all[i]]
  }
  return all.slice(0, count).sort((a, b) => a - b)
}
