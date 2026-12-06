import { KNOWN_MINT_IDS, SKR_MINT } from '@/lib/config'
import { isValidAddress } from '@/lib/address'
import {
  coingeckoIdsFor,
  deploymentOf,
  isPayable,
  PAY_TOKENS,
  resolvePayToken,
  tokenByMint,
  tokensFor,
  WATCH_ASSETS,
} from '@/lib/tokens'

describe('token registry', () => {
  it('pins the CoinGecko-verified mainnet mints, ids and decimals', () => {
    // Verified against api.coingecko.com /coins/{id} detail_platforms.solana and mainnet getAccountInfo (docs/TOKENS.md).
    expect(deploymentOf('USDC', 'mainnet')).toMatchObject({
      coingeckoId: 'usd-coin',
      mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      decimals: 6,
    })
    expect(deploymentOf('USDT', 'mainnet')).toMatchObject({
      coingeckoId: 'tether',
      mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
      decimals: 6,
    })
    expect(deploymentOf('SOL', 'mainnet')).toMatchObject({ coingeckoId: 'solana', mint: null, decimals: 9 })
    expect(deploymentOf('cbBTC', 'mainnet')).toMatchObject({
      coingeckoId: 'coinbase-wrapped-btc',
      mint: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij',
      decimals: 8,
    })
    expect(deploymentOf('whETH', 'mainnet')).toMatchObject({
      coingeckoId: 'ethereum-wormhole',
      mint: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs',
      decimals: 8,
    })
    expect(deploymentOf('USDC', 'devnet').mint).toBe('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU')
  })

  it('every mint is a valid address and unique per network', () => {
    for (const net of ['devnet', 'mainnet'] as const) {
      const mints = tokensFor(net)
        .map((t) => t.networks[net]!.mint)
        .filter((m): m is string => m !== null)
      for (const m of mints) expect(isValidAddress(m)).toBe(true)
      expect(new Set(mints).size).toBe(mints.length)
    }
  })

  it('gates tokens per network: devnet has SOL + USDC only', () => {
    expect(tokensFor('devnet').map((t) => t.symbol)).toEqual(['USDC', 'SOL'])
    expect(tokensFor('mainnet').map((t) => t.symbol)).toEqual(['USDC', 'USDT', 'SOL', 'cbBTC', 'whETH'])
    expect(isPayable('USDT', 'devnet')).toBe(false)
    expect(isPayable('cbBTC', 'mainnet')).toBe(true)
    expect(() => deploymentOf('whETH', 'devnet')).toThrow('not available on devnet')
    expect(coingeckoIdsFor('devnet')).toEqual(['usd-coin', 'solana'])
  })

  it('does not accept Litecoin or native BTC/ETH as payment', () => {
    expect(PAY_TOKENS.some((t) => /ltc|litecoin/i.test(t.symbol + t.coingeckoId))).toBe(false)
    expect(isPayable('LTC', 'mainnet')).toBe(false)
    const ltc = WATCH_ASSETS.find((a) => a.symbol === 'LTC')!
    expect(ltc.coingeckoId).toBe('litecoin')
    expect(ltc.payWith).toBeUndefined()
    expect(WATCH_ASSETS.find((a) => a.symbol === 'BTC')?.payWith).toBe('cbBTC')
    expect(WATCH_ASSETS.find((a) => a.symbol === 'ETH')?.payWith).toBe('whETH')
  })

  it('resolves aliases and reverse-looks-up mints', () => {
    expect(resolvePayToken('bitcoin', 'mainnet')?.symbol).toBe('cbBTC')
    expect(resolvePayToken('ETH', 'mainnet')?.symbol).toBe('whETH')
    expect(resolvePayToken('btc', 'devnet')).toBeUndefined()
    expect(resolvePayToken('sol', 'devnet')?.symbol).toBe('SOL')
    expect(resolvePayToken('ltc', 'mainnet')).toBeUndefined()
    expect(tokenByMint(null, 'devnet')?.symbol).toBe('SOL')
    expect(tokenByMint('cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', 'mainnet')?.symbol).toBe('cbBTC')
    expect(tokenByMint('cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', 'devnet')).toBeUndefined()
  })

  it('feeds the wallet price map', () => {
    expect(KNOWN_MINT_IDS['cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij']).toEqual({
      id: 'coinbase-wrapped-btc',
      symbol: 'cbBTC',
    })
    expect(KNOWN_MINT_IDS['4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'].id).toBe('usd-coin')
    expect(KNOWN_MINT_IDS[SKR_MINT].id).toBe('seeker')
  })
})
