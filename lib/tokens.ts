/**
 * Token registry: which cryptocurrencies a member can pay a Circle share with
 * on Solana mainnet (and on devnet, the Test network: SOL and USDC only), and
 * which assets are shown as prices only. Devnet tokens are priced with the same
 * CoinGecko ids as their mainnet counterparts.
 *
 * Every mainnet mint and CoinGecko id below was checked against CoinGecko
 * (`GET /api/v3/coins/{id}` → `detail_platforms.solana`) and the decimals and
 * owning program against Solana mainnet RPC (`getAccountInfo`, jsonParsed) on
 * 6 Dec 2026. Sources are listed in docs/TOKENS.md.
 */
import { getActiveNetwork, type NetworkId } from './network'

export type PayTokenSymbol = 'USDC' | 'USDT' | 'SOL' | 'cbBTC' | 'whETH'

export interface TokenDeployment {
  /** SPL mint address, or null for native SOL (sent with a System Program transfer). */
  mint: string | null
  decimals: number
}

export interface PayToken {
  symbol: PayTokenSymbol
  name: string
  /** CoinGecko coin id used for /simple/price and /coins/{id}/market_chart. */
  coingeckoId: string
  /** What the token represents, for the UI. */
  tracks: string
  stable: boolean
  /** Token program that owns the mint (all current entries use the classic SPL Token program). */
  program: 'native' | 'spl-token'
  networks: Partial<Record<NetworkId, TokenDeployment>>
}

export const NATIVE_SOL_DECIMALS = 9
export const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112'
/** Circle's USDC on Solana devnet (6 decimals). Only SOL and USDC are payable on the Test network. */
export const DEVNET_USDC_MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'

export const PAY_TOKENS: readonly PayToken[] = [
  {
    symbol: 'USDC',
    name: 'USD Coin',
    coingeckoId: 'usd-coin',
    tracks: 'US dollar stablecoin (Circle)',
    stable: true,
    program: 'spl-token',
    networks: {
      mainnet: { mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', decimals: 6 },
      // Circle's devnet USDC (free from faucet.circle.com). Test network only, no real value.
      devnet: { mint: DEVNET_USDC_MINT, decimals: 6 },
    },
  },
  {
    symbol: 'USDT',
    name: 'Tether',
    coingeckoId: 'tether',
    tracks: 'US dollar stablecoin (Tether)',
    stable: true,
    program: 'spl-token',
    networks: { mainnet: { mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', decimals: 6 } },
  },
  {
    symbol: 'SOL',
    name: 'Solana',
    coingeckoId: 'solana',
    tracks: 'Native SOL',
    stable: false,
    program: 'native',
    networks: {
      mainnet: { mint: null, decimals: NATIVE_SOL_DECIMALS },
      devnet: { mint: null, decimals: NATIVE_SOL_DECIMALS },
    },
  },
  {
    symbol: 'cbBTC',
    name: 'Coinbase Wrapped BTC',
    coingeckoId: 'coinbase-wrapped-btc',
    tracks: 'Bitcoin, 1:1 backed by Coinbase',
    stable: false,
    program: 'spl-token',
    networks: { mainnet: { mint: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', decimals: 8 } },
  },
  {
    symbol: 'whETH',
    name: 'Ethereum (Wormhole)',
    coingeckoId: 'ethereum-wormhole',
    tracks: 'Ether bridged by Wormhole',
    stable: false,
    program: 'spl-token',
    networks: { mainnet: { mint: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs', decimals: 8 } },
  },
]

/** Assets Orbit shows prices for but does not accept as payment (no reliable Solana token, or it is the native L1 asset). */
export interface WatchAsset {
  coingeckoId: string
  symbol: string
  name: string
  /** Why it cannot be used to pay a Circle share. */
  note: string
  /** The payable Solana token that tracks it, if any. */
  payWith?: PayTokenSymbol
}

export const WATCH_ASSETS: readonly WatchAsset[] = [
  {
    coingeckoId: 'bitcoin',
    symbol: 'BTC',
    name: 'Bitcoin',
    note: 'Native BTC lives on Bitcoin. Pay with cbBTC on Solana.',
    payWith: 'cbBTC',
  },
  {
    coingeckoId: 'ethereum',
    symbol: 'ETH',
    name: 'Ethereum',
    note: 'Native ETH lives on Ethereum. Pay with whETH on Solana.',
    payWith: 'whETH',
  },
  {
    coingeckoId: 'litecoin',
    symbol: 'LTC',
    name: 'Litecoin',
    note: 'CoinGecko lists no Solana token for Litecoin, so it is shown as a price only.',
  },
  { coingeckoId: 'solana', symbol: 'SOL', name: 'Solana', note: 'Payable in Circles.', payWith: 'SOL' },
  {
    coingeckoId: 'seeker',
    symbol: 'SKR',
    name: 'Seeker',
    note: 'Shown for Seeker owners. Not a Circle payment token.',
  },
  {
    coingeckoId: 'usd-coin',
    symbol: 'USDC',
    name: 'USD Coin',
    note: 'Payable in Circles.',
    payWith: 'USDC',
  },
  { coingeckoId: 'tether', symbol: 'USDT', name: 'Tether', note: 'Payable in Circles.', payWith: 'USDT' },
]

export function isPayTokenSymbol(v: unknown): v is PayTokenSymbol {
  return typeof v === 'string' && PAY_TOKENS.some((t) => t.symbol === v)
}

/** Tokens a member can pay with on a network (default: the one Orbit is on), in display order (stablecoins first). */
export function tokensFor(network: NetworkId = getActiveNetwork()): PayToken[] {
  return PAY_TOKENS.filter((t) => !!t.networks[network])
}

export function isPayable(symbol: string, network: NetworkId = getActiveNetwork()): boolean {
  return tokensFor(network).some((t) => t.symbol === symbol)
}

export function getPayToken(symbol: string): PayToken | undefined {
  return PAY_TOKENS.find((t) => t.symbol === symbol)
}

/** The token and its deployment on a network. Throws if the token is not payable there. */
export function deploymentOf(symbol: string, network: NetworkId = getActiveNetwork()): PayToken & TokenDeployment {
  const t = getPayToken(symbol)
  const d = t?.networks[network]
  if (!t || !d) throw new Error(`${symbol} is not available on ${network}`)
  return { ...t, ...d }
}

/** Reverse lookup: which registry token is this mint on this network ('SOL' for native). */
export function tokenByMint(mint: string | null, network: NetworkId = getActiveNetwork()): PayToken | undefined {
  return tokensFor(network).find((t) => t.networks[network]!.mint === mint)
}

/** Case-insensitive symbol lookup with friendly aliases ("btc" → cbBTC, "eth" → whETH). */
export function resolvePayToken(input: string, network: NetworkId = getActiveNetwork()): PayToken | undefined {
  const q = input.trim().toLowerCase()
  const alias: Record<string, PayTokenSymbol> = {
    usdc: 'USDC',
    usdt: 'USDT',
    tether: 'USDT',
    sol: 'SOL',
    solana: 'SOL',
    btc: 'cbBTC',
    bitcoin: 'cbBTC',
    cbbtc: 'cbBTC',
    eth: 'whETH',
    ether: 'whETH',
    ethereum: 'whETH',
    weth: 'whETH',
    wheth: 'whETH',
  }
  const sym = alias[q]
  return sym && isPayable(sym, network) ? getPayToken(sym) : undefined
}

/** CoinGecko ids needed to price every payable token (one /simple/price call). */
export function coingeckoIdsFor(network: NetworkId = getActiveNetwork()): string[] {
  return [...new Set(tokensFor(network).map((t) => t.coingeckoId))]
}
