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
    // mainnet is the default cluster
    expect(deploymentOf('USDC')).toEqual(deploymentOf('USDC', 'mainnet'))
  })

  it('every mint is a valid address and unique', () => {
    const mints = tokensFor()
      .map((t) => t.networks.mainnet!.mint)
      .filter((m): m is string => m !== null)
    for (const m of mints) expect(isValidAddress(m)).toBe(true)
    expect(new Set(mints).size).toBe(mints.length)
  })

  it('mainnet pays in USDC, USDT, SOL, cbBTC, whETH; devnet (Test) only in SOL and USDC', () => {
    expect(tokensFor().map((t) => t.symbol)).toEqual(['USDC', 'USDT', 'SOL', 'cbBTC', 'whETH'])
    expect(isPayable('USDT')).toBe(true)
    expect(isPayable('cbBTC', 'mainnet')).toBe(true)
    for (const t of PAY_TOKENS)
      expect(Object.keys(t.networks).sort()).toEqual(
        t.symbol === 'USDC' || t.symbol === 'SOL' ? ['devnet', 'mainnet'] : ['mainnet'],
      )
    expect(() => deploymentOf('DOGE')).toThrow('not available on mainnet')
    expect(coingeckoIdsFor()).toEqual(['usd-coin', 'tether', 'solana', 'coinbase-wrapped-btc', 'ethereum-wormhole'])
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
    expect(resolvePayToken('btc')?.symbol).toBe('cbBTC')
    expect(resolvePayToken('sol')?.symbol).toBe('SOL')
    expect(resolvePayToken('ltc', 'mainnet')).toBeUndefined()
    expect(tokenByMint(null)?.symbol).toBe('SOL')
    expect(tokenByMint('cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', 'mainnet')?.symbol).toBe('cbBTC')
    // the devnet USDC mint is only recognised on devnet
    expect(tokenByMint('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU')).toBeUndefined()
    expect(tokenByMint('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU', 'devnet')?.symbol).toBe('USDC')
  })

  it('feeds the wallet price map', () => {
    expect(KNOWN_MINT_IDS['cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij']).toEqual({
      id: 'coinbase-wrapped-btc',
      symbol: 'cbBTC',
    })
    expect(KNOWN_MINT_IDS['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'].id).toBe('usd-coin')
    // devnet USDC (Test network) is priced as USDC
    expect(KNOWN_MINT_IDS['4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'].id).toBe('usd-coin')
    expect(KNOWN_MINT_IDS[SKR_MINT].id).toBe('seeker')
  })
})
