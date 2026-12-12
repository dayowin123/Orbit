/**
 * Static configuration for Teza8. No secrets live here: CoinGecko is reached
 * only through the Teza8 proxy, which holds the API key server-side.
 */

import { PAY_TOKENS, WRAPPED_SOL_MINT } from './tokens'
import { BRAND } from './brand'

export const APP_NAME = BRAND.name
export const APP_TAGLINE = BRAND.tagline

/** Teza8 runs on Solana mainnet only. The type is kept so pure helpers stay explicit about the cluster. */
export type NetworkId = 'mainnet'
export const NETWORK: NetworkId = 'mainnet'

/** Mobile Wallet Adapter chain id. */
export const SOLANA_CHAIN = 'solana:mainnet' as const

/**
 * Mainnet RPC for reads (balances, blockhash, signatures). The wallet itself broadcasts the
 * transaction (signAndSendTransactions), so sending never depends on this endpoint.
 * Free, keyless defaults (both checked Dec 2026): Solana Labs' public endpoint, and PublicNode as
 * the fallback used on 429 / 403 / 5xx / network errors. Override with a private RPC at build time.
 */
export const RPC_URL = process.env.EXPO_PUBLIC_SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com'
export const RPC_FALLBACK_URL = process.env.EXPO_PUBLIC_SOLANA_RPC_FALLBACK_URL || 'https://solana-rpc.publicnode.com'

export const explorerTxUrl = (signature: string) => `https://explorer.solana.com/tx/${signature}`

/** Seeker (SKR) token. CoinGecko id "seeker". */
export const SKR_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3'
export const SKR_COINGECKO_ID = 'seeker'

/** Seeker Genesis Token group mint (mainnet only). */
export const SGT_GROUP = 'GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te'

export const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
export const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS5EPFLC1PHnBqCXEpPxuEb'

/**
 * Well-known mints mapped to CoinGecko ids so Home and Profile can price them.
 * Payable tokens come from the token registry (lib/tokens.ts); the rest are extras for display.
 */
export const KNOWN_MINT_IDS: Record<string, { id: string; symbol: string }> = {
  ...Object.fromEntries(
    PAY_TOKENS.flatMap((t) =>
      Object.values(t.networks)
        .filter((d) => d.mint)
        .map((d) => [d.mint as string, { id: t.coingeckoId, symbol: t.symbol }]),
    ),
  ),
  [WRAPPED_SOL_MINT]: { id: 'solana', symbol: 'wSOL' },
  [SKR_MINT]: { id: SKR_COINGECKO_ID, symbol: 'SKR' },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: { id: 'jupiter-exchange-solana', symbol: 'JUP' },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: { id: 'bonk', symbol: 'BONK' },
}

/** Default proxy URL. Override in Settings or with EXPO_PUBLIC_ORBIT_PROXY_URL at build time. */
export const DEFAULT_PROXY_URL =
  process.env.EXPO_PUBLIC_ORBIT_PROXY_URL || 'https://orbit-coingecko-proxy.bromo981.workers.dev'

/**
 * Mobile Wallet Adapter identity origin: the Teza8 Worker, which serves the app icon and the
 * Digital Asset Links file that proves this Android app (com.dayowin.teza8) belongs to it.
 * Fixed on purpose (not the Settings proxy URL), so the wallet always sees the same verified app.
 */
export const IDENTITY_URI = 'https://orbit-coingecko-proxy.bromo981.workers.dev'
export const ANDROID_PACKAGE = 'com.dayowin.teza8'

export const COINGECKO_ATTRIBUTION = {
  text: 'Price data by CoinGecko',
  url: 'https://www.coingecko.com?utm_source=teza8&utm_medium=referral',
}
export const GECKOTERMINAL_ATTRIBUTION = {
  text: 'Onchain data by GeckoTerminal',
  url: 'https://www.geckoterminal.com?utm_source=teza8&utm_medium=referral',
}

export const MEMO_PROGRAM_ID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
