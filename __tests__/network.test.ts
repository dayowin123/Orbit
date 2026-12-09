import {
  DEVNET_RPC_URL,
  explorerTxUrl,
  getActiveNetwork,
  isNetworkId,
  networkConfig,
  networkLabel,
  NETWORKS,
  RPC_FALLBACK_URL,
  RPC_URL,
  setActiveNetwork,
} from '@/lib/config'
import {
  DEFAULT_WIDGET_COIN,
  migrateCircles,
  migrateSettings,
  Settings,
  WIDGET_COINS,
  widgetCoinOf,
} from '@/lib/settings'
import { coingeckoIdsFor, deploymentOf, DEVNET_USDC_MINT, isPayable, resolvePayToken, tokensFor } from '@/lib/tokens'
import {
  buildInviteUrl,
  decodeInvite,
  encodeInvite,
  generateCircleId,
  parseInviteUrl,
  validateCircle,
} from '@/lib/circle/invite'
import { circleNetwork, circlesOn, isTestCircleId } from '@/lib/circle/types'
import { mergeSync, parseSynced } from '@/lib/circle/sync'
import { circleSummary } from '@/lib/circle/summary'
import { chartWidthFor, widgetLayout } from '@/lib/widget-layout'
import { networkHint, walletErrorMessage, WalletTimeoutError } from '@/lib/wallet-errors'
import { base64urlEncode, utf8Encode } from '@/lib/base64url'
import { keys, makeCircle } from './fixtures'

const DEFAULTS: Settings = {
  proxyUrl: 'https://proxy.example',
  notifications: true,
  voiceReplies: true,
  name: '',
  avatarId: null,
  namePrompted: false,
  network: 'mainnet',
  widgetCoin: 'seeker',
  widgetShowBalance: true,
  widgetShowCircle: true,
}

afterEach(() => setActiveNetwork('mainnet'))

describe('network setting', () => {
  it('defaults to Main and accepts only mainnet or devnet', () => {
    expect(getActiveNetwork()).toBe('mainnet')
    expect(isNetworkId('devnet')).toBe(true)
    expect(isNetworkId('testnet')).toBe(false)
    setActiveNetwork('devnet')
    expect(getActiveNetwork()).toBe('devnet')
    setActiveNetwork('nonsense')
    expect(getActiveNetwork()).toBe('mainnet')
    expect(networkLabel('mainnet')).toBe('Main')
    expect(networkLabel('devnet')).toBe('Test')
  })

  it('persists through settings migration and falls back to Main', () => {
    expect(migrateSettings({ network: 'devnet' }, DEFAULTS).network).toBe('devnet')
    expect(migrateSettings({ network: 'mainnet' }, DEFAULTS).network).toBe('mainnet')
    expect(migrateSettings({}, DEFAULTS).network).toBe('mainnet')
    expect(migrateSettings({ network: 42 }, DEFAULTS).network).toBe('mainnet')
  })

  it('uses solana:devnet and the public devnet RPC on Test, mainnet RPC + fallback on Main', () => {
    expect(NETWORKS.devnet.chain).toBe('solana:devnet')
    expect(NETWORKS.devnet.rpcUrls).toEqual(['https://api.devnet.solana.com'])
    expect(DEVNET_RPC_URL).toBe('https://api.devnet.solana.com')
    expect(NETWORKS.mainnet.chain).toBe('solana:mainnet')
    expect(NETWORKS.mainnet.rpcUrls).toEqual([RPC_URL, RPC_FALLBACK_URL])
    expect(networkConfig('bogus' as any).id).toBe('mainnet')
  })

  it('links devnet transactions to the devnet explorer', () => {
    expect(explorerTxUrl('sig')).toBe('https://explorer.solana.com/tx/sig')
    expect(explorerTxUrl('sig', 'devnet')).toBe('https://explorer.solana.com/tx/sig?cluster=devnet')
    setActiveNetwork('devnet')
    expect(explorerTxUrl('sig')).toContain('cluster=devnet')
  })

  it('tells the user to turn Testnet Mode on when Orbit is on Test', () => {
    expect(networkHint('mainnet')).toMatch(/Testnet Mode must be off/)
    setActiveNetwork('devnet')
    expect(networkHint()).toMatch(/Testnet Mode on/)
    expect(walletErrorMessage(new WalletTimeoutError('connect'), 'connect')).toMatch(/devnet/)
  })
})

describe('tokens by network', () => {
  it('pays only SOL and USDC on devnet, with the devnet USDC mint', () => {
    expect(tokensFor('devnet').map((t) => t.symbol)).toEqual(['USDC', 'SOL'])
    expect(deploymentOf('USDC', 'devnet')).toMatchObject({ mint: DEVNET_USDC_MINT, decimals: 6 })
    expect(DEVNET_USDC_MINT).toBe('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU')
    expect(deploymentOf('SOL', 'devnet')).toMatchObject({ mint: null, decimals: 9 })
    expect(isPayable('USDT', 'devnet')).toBe(false)
    expect(() => deploymentOf('cbBTC', 'devnet')).toThrow('not available on devnet')
    expect(resolvePayToken('btc', 'devnet')).toBeUndefined()
    expect(resolvePayToken('usdc', 'devnet')?.symbol).toBe('USDC')
  })

  it('prices devnet tokens with the same CoinGecko ids', () => {
    expect(coingeckoIdsFor('devnet')).toEqual(['usd-coin', 'solana'])
  })

  it('follows the active network by default', () => {
    setActiveNetwork('devnet')
    expect(tokensFor().map((t) => t.symbol)).toEqual(['USDC', 'SOL'])
    setActiveNetwork('mainnet')
    expect(tokensFor()).toHaveLength(5)
  })
})

describe('Circles carry their network', () => {
  const seq = () => {
    let i = 0
    return () => (i++ % 36) / 36
  }

  it('marks Test Circle ids so the network survives the shared server', () => {
    const main = generateCircleId(seq())
    const test = generateCircleId(seq(), 'devnet')
    expect(main).toMatch(/^[a-z0-9]{10}$/)
    expect(test).toMatch(/^[a-z0-9]{10}test$/)
    expect(isTestCircleId(test)).toBe(true)
    expect(isTestCircleId(main)).toBe(false)
    // a 10-character id that happens to end in "test" is still Main
    expect(isTestCircleId('abcdeftest')).toBe(false)
    expect(circleNetwork({ id: test })).toBe('devnet')
  })

  it('round-trips a Test Circle through an invite with its network', () => {
    const c = makeCircle({ id: 'abc123xyz0test', network: 'devnet' })
    expect(validateCircle(c)).toEqual([])
    const back = parseInviteUrl(buildInviteUrl(c))
    expect(back.network).toBe('devnet')
    expect(back).toEqual(c)
  })

  it('rejects a Circle whose network does not match its id', () => {
    expect(validateCircle(makeCircle({ network: 'devnet' }))).toContain('Circle id does not match its network')
    expect(validateCircle(makeCircle({ id: 'abc123xyz0test', network: 'mainnet' }))).toContain(
      'Circle id does not match its network',
    )
    expect(() => encodeInvite(makeCircle({ network: 'devnet' }))).toThrow()
  })

  it('opens old invites with no network as Main', () => {
    const wire = { i: 'abc123xyz0', n: 'Old', u: 5, c: 'weekly', s: '2026-12-07', p: keys }
    const c = decodeInvite(base64urlEncode(utf8Encode(JSON.stringify(wire))))
    expect(c.network).toBe('mainnet')
  })

  it('keeps the Test tag through a sync even though the server says mainnet', () => {
    const s = parseSynced({
      circle: { ...makeCircle({ id: 'abc123xyz0test' }), network: 'mainnet' },
      host: keys[0],
      version: 1,
    })
    expect(s?.circle.network).toBe('devnet')
    const merged = mergeSync([], {}, [s!], keys[0])
    expect(merged.circles[0].network).toBe('devnet')
  })

  it('loads stored Circles with the network their id gives', () => {
    const stored = [
      makeCircle({ id: 'abc123xyz0' }),
      { ...makeCircle({ id: 'zzz123xyz0' }), network: 'devnet' },
      makeCircle({ id: 'abc123xyz0test', network: 'devnet' }),
    ]
    expect(migrateCircles(stored).map((c) => c.network)).toEqual(['mainnet', 'mainnet', 'devnet'])
  })

  it('shows each Circle only on its own network', () => {
    const list = [makeCircle(), makeCircle({ id: 'abc123xyz0test', network: 'devnet' })]
    expect(circlesOn(list, 'mainnet').map((c) => c.id)).toEqual(['abc123xyz0'])
    expect(circlesOn(list, 'devnet').map((c) => c.id)).toEqual(['abc123xyz0test'])
  })
})

describe('Circle summary card', () => {
  it('reports the round, progress and collector', () => {
    const c = makeCircle({ startDate: '2026-12-07' })
    const s = circleSummary(c, [], keys[1], new Date('2026-12-08T12:00:00Z'))
    expect(s.status).toBe('Round 1 of 4')
    expect(s.stage).toBe('active')
    expect(s.paid).toBe(0)
    expect(s.owed).toBe(3)
    expect(s.progress).toBe(0)
    expect(s.payoutUsd).toBe(30)
    expect(s.collector).toBe(keys[0])
    expect(s.myRound).toBe(2)
  })

  it('says when a Circle is waiting or has not started', () => {
    const alone = makeCircle({ members: [keys[0]] })
    expect(circleSummary(alone, [], keys[0], new Date('2026-12-08T00:00:00Z')).stage).toBe('waiting')
    const later = makeCircle({ startDate: '2027-01-05' })
    expect(circleSummary(later, [], null, new Date('2026-12-08T00:00:00Z')).status).toBe('Starts Jan 5')
  })
})

describe('widget', () => {
  it('picks small, medium or large from the launcher size', () => {
    expect(widgetLayout(110, 40)).toBe('small') // 2x1
    expect(widgetLayout(250, 60)).toBe('small') // 4x1 is too short for a chart
    expect(widgetLayout(120, 180)).toBe('small') // too narrow for a chart
    expect(widgetLayout(160, 160)).toBe('medium') // 2x2
    expect(widgetLayout(250, 120)).toBe('medium') // 4x2 short
    expect(widgetLayout(250, 180)).toBe('large') // 4x3
    expect(widgetLayout(320, 300)).toBe('large')
    expect(widgetLayout(0, 0)).toBe('medium') // unknown size
    expect(widgetLayout(NaN, 100)).toBe('medium')
  })

  it('sizes the chart to the widget', () => {
    expect(chartWidthFor(110, 'small')).toBe(0)
    expect(chartWidthFor(180, 'medium')).toBe(152)
    expect(chartWidthFor(250, 'large')).toBe(112)
    expect(chartWidthFor(2000, 'medium')).toBe(320)
    expect(chartWidthFor(100, 'large')).toBe(60)
  })

  it('stores the coin and tile toggles, SKR by default', () => {
    expect(DEFAULT_WIDGET_COIN).toBe('seeker')
    expect(WIDGET_COINS.map((c) => c.symbol)).toEqual(expect.arrayContaining(['SKR', 'SOL', 'BTC', 'ETH']))
    const s = migrateSettings({ widgetCoin: 'bitcoin', widgetShowBalance: false }, DEFAULTS)
    expect(s.widgetCoin).toBe('bitcoin')
    expect(s.widgetShowBalance).toBe(false)
    expect(s.widgetShowCircle).toBe(true)
    expect(migrateSettings({ widgetCoin: 'dogecoin' }, DEFAULTS).widgetCoin).toBe('seeker')
    expect(widgetCoinOf('nope').symbol).toBe('SKR')
    expect(widgetCoinOf('ethereum').symbol).toBe('ETH')
  })
})
