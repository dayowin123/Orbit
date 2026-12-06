/**
 * Static configuration for Orbit. No secrets live here: CoinGecko is reached
 * only through the Orbit proxy, which holds the API key server-side.
 */

import { PAY_TOKENS, WRAPPED_SOL_MINT } from './tokens'

export type NetworkId = 'devnet' | 'mainnet'

export const NETWORKS: Record<NetworkId, { label: string; rpcUrl: string; chain: 'solana:devnet' | 'solana:mainnet' }> =
  {
    devnet: { label: 'Devnet', rpcUrl: 'https://api.devnet.solana.com', chain: 'solana:devnet' },
    mainnet: { label: 'Mainnet', rpcUrl: 'https://api.mainnet-beta.solana.com', chain: 'solana:mainnet' },
  }

export const DEFAULT_NETWORK: NetworkId = 'devnet'

/** Seeker (SKR) token. CoinGecko id "seeker". */
export const SKR_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3'
export const SKR_COINGECKO_ID = 'seeker'

/** Seeker Genesis Token group mint (mainnet only). */
export const SGT_GROUP = 'GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te'

export const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
export const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS5EPFLC1PHnBqCXEpPxuEb'

/**
 * Well-known mints mapped to CoinGecko ids so the Wallet tab can price them.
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

export const COINGECKO_ATTRIBUTION = {
  text: 'Price data by CoinGecko',
  url: 'https://www.coingecko.com?utm_source=orbit&utm_medium=referral',
}
export const GECKOTERMINAL_ATTRIBUTION = {
  text: 'Onchain data by GeckoTerminal',
  url: 'https://www.geckoterminal.com?utm_source=orbit&utm_medium=referral',
}

export const MEMO_PROGRAM_ID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
