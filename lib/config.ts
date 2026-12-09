/**
 * Static configuration for Orbit. No secrets live here: CoinGecko is reached
 * only through the Orbit proxy, which holds the API key server-side.
 */

import { PAY_TOKENS, WRAPPED_SOL_MINT } from './tokens'

import { DEFAULT_NETWORK, getActiveNetwork, isNetworkId, NetworkId } from './network'

/** Solana cluster: Main (mainnet, default) or Test (devnet). The same APK serves both. */
export {
  DEFAULT_NETWORK,
  getActiveNetwork,
  isNetworkId,
  NETWORK_IDS,
  networkLabel,
  setActiveNetwork,
  type NetworkId,
} from './network'

/** Mobile Wallet Adapter chain id (mainnet). Use chainFor(network) for the active one. */
export const SOLANA_CHAIN = 'solana:mainnet' as const
export const SOLANA_DEVNET_CHAIN = 'solana:devnet' as const

/**
 * Mainnet RPC for reads (balances, blockhash, signatures). The wallet itself broadcasts the
 * transaction (signAndSendTransactions), so sending never depends on this endpoint.
 * Free, keyless defaults (both checked Dec 2026): Solana Labs' public endpoint, and PublicNode as
 * the fallback used on 429 / 403 / 5xx / network errors. Override with a private RPC at build time.
 */
export const RPC_URL = process.env.EXPO_PUBLIC_SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com'
export const RPC_FALLBACK_URL = process.env.EXPO_PUBLIC_SOLANA_RPC_FALLBACK_URL || 'https://solana-rpc.publicnode.com'
/** Devnet (Test network): Solana Labs' public endpoint. Supports requestAirdrop (rate limited). */
export const DEVNET_RPC_URL = 'https://api.devnet.solana.com'
/** Web faucet for when the in-app airdrop is rate limited. */
export const DEVNET_FAUCET_URL = 'https://faucet.solana.com'

export interface NetworkConfig {
  id: NetworkId
  /** Short label shown in the app ("Main" / "Test"). */
  label: string
  chain: typeof SOLANA_CHAIN | typeof SOLANA_DEVNET_CHAIN
  /** Primary RPC first, then fallbacks. */
  rpcUrls: string[]
}

export const NETWORKS: Record<NetworkId, NetworkConfig> = {
  mainnet: { id: 'mainnet', label: 'Main', chain: SOLANA_CHAIN, rpcUrls: [RPC_URL, RPC_FALLBACK_URL] },
  devnet: { id: 'devnet', label: 'Test', chain: SOLANA_DEVNET_CHAIN, rpcUrls: [DEVNET_RPC_URL] },
}

export const networkConfig = (n: NetworkId): NetworkConfig => NETWORKS[isNetworkId(n) ? n : DEFAULT_NETWORK]

export const explorerTxUrl = (signature: string, network: NetworkId = getActiveNetwork()) =>
  `https://explorer.solana.com/tx/${signature}${network === 'devnet' ? '?cluster=devnet' : ''}`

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
