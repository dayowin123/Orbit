import { actionToIntent, buildAssistantContext, mentionsPrice, parseAiReply, trimHistory } from '@/lib/ai'
import {
  CONNECT_TIMEOUT_MS,
  isUserCancel,
  shouldResetAuthorization,
  WalletClosedError,
  walletErrorMessage,
  walletErrorTitle,
  WalletTimeoutError,
  withTimeout,
} from '@/lib/wallet-errors'
import { Circle } from '@/lib/circle/types'

const ME = '9hSR6BmcVyJMTU8Xw6szY4sWsS8bSu6CyTX6mGxVRUJE'
const ALICE = 'Gh9ZwEmdLJ8DscKNTkTqPbNwLNNBjuSzaG9Vp2KGtKJr'
const BOB = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'

describe('AI assistant: action parsing', () => {
  it('maps a send action to a send intent', () => {
    expect(actionToIntent({ type: 'send', amount: 5, token: 'usdc', to: 'Sam' })).toEqual({
      type: 'send',
      amount: 5,
      token: 'USDC',
      to: 'Sam',
    })
    expect(actionToIntent({ type: 'send', amount: '2.5', token: '$SOL', to: ' Ada ' })).toEqual({
      type: 'send',
      amount: 2.5,
      token: 'SOL',
      to: 'Ada',
    })
  })

  it('maps pay_circle with optional circle and token', () => {
    expect(actionToIntent({ type: 'pay_circle' })).toEqual({ type: 'pay_circle' })
    expect(actionToIntent({ type: 'pay_circle', circle: 'Family', token: 'sol' })).toEqual({
      type: 'pay_circle',
      circle: 'Family',
      token: 'SOL',
    })
  })

  it('drops malformed or unknown actions', () => {
    expect(actionToIntent(null)).toBeNull()
    expect(actionToIntent({ type: 'drain_wallet' })).toBeNull()
    expect(actionToIntent({ type: 'send', amount: -1, token: 'USDC', to: 'Sam' })).toBeNull()
    expect(actionToIntent({ type: 'send', amount: 1e12, token: 'USDC', to: 'Sam' })).toBeNull()
    expect(actionToIntent({ type: 'send', amount: 5, token: 'U S D C!!', to: 'Sam' })).toBeNull()
    expect(actionToIntent({ type: 'send', amount: 5, token: 'USDC', to: '' })).toBeNull()
  })

  it('parses a proxy reply with CoinGecko coins', () => {
    const r = parseAiReply({
      reply: 'Bitcoin is $97,000.',
      action: null,
      usedCoinGecko: true,
      coins: [{ id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', priceUsd: 97000, change24hPct: 1.2 }, { bad: 1 }],
    })
    expect(r.reply).toBe('Bitcoin is $97,000.')
    expect(r.intent).toBeNull()
    expect(r.usedCoinGecko).toBe(true)
    expect(r.coins).toHaveLength(1)
  })

  it('parses a reply that carries a payment action', () => {
    const r = parseAiReply({ reply: '', action: { type: 'pay_circle', token: 'USDT' } })
    expect(r.intent).toEqual({ type: 'pay_circle', token: 'USDT' })
    expect(r.usedCoinGecko).toBe(false)
  })

  it('rejects empty or broken replies so the app falls back offline', () => {
    expect(() => parseAiReply(null)).toThrow()
    expect(() => parseAiReply({ reply: '  ' })).toThrow()
  })

  it('spots dollar prices for the attribution line', () => {
    expect(mentionsPrice('SOL is $142.10 now')).toBe(true)
    expect(mentionsPrice('You are in 2 Circles')).toBe(false)
  })
})

describe('AI assistant: memory and context', () => {
  it('sends only the last 20 turns', () => {
    const msgs = Array.from({ length: 30 }, (_, i) => ({
      role: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant',
      content: `m${i}`,
      coingecko: true,
    }))
    const t = trimHistory(msgs)
    expect(t).toHaveLength(20)
    expect(t[0]).toEqual({ role: 'user', content: 'm10' })
    expect(t[19].content).toBe('m29')
  })

  it('builds a compact snapshot without full member addresses', () => {
    const circle: Circle = {
      id: 'fam123',
      name: 'Family',
      amountUsd: 20,
      cadence: 'weekly',
      startDate: '2026-12-01',
      members: [ALICE, ME, BOB],
      network: 'mainnet',
    }
    const ctx = buildAssistantContext({
      address: ME,
      walletUsd: 123.456,
      holdings: [{ symbol: 'SOL', amount: 1.23456789, valueUsd: 170.1234 }],
      circles: [circle],
      prices: { SOL: 140 },
      contacts: ['Sam'],
      userName: 'Bromo',
      names: { [ALICE]: 'Alice' },
      hosts: { fam123: ALICE },
      settings: { notifications: true, voiceReplies: false, avatarId: 3 },
      now: new Date('2026-12-06T12:00:00Z'),
    })
    expect((ctx.user as any).walletConnected).toBe(true)
    expect((ctx.user as any).name).toBe('Bromo')
    expect((ctx.settings as any).voiceReplies).toBe(false)
    expect(ctx.walletValueUsd).toBe(123.46)
    expect(ctx.payableTokens).toEqual(['USDC', 'USDT', 'SOL', 'cbBTC', 'whETH'])
    expect(ctx.network).toBe('solana-mainnet')
    const json = JSON.stringify(ctx)
    expect(json.includes(ALICE)).toBe(false)
    expect(json.includes(ME)).toBe(false)
    const c = (ctx.circles as any[])[0]
    expect(c).toMatchObject({
      name: 'Family',
      shareUsd: 20,
      payoutPerRoundUsd: 40,
      round: 1,
      yourPayoutDate: '2026-12-08',
    })
    expect(c.createdBy).toBe('Alice')
    expect(c.members.map((m: any) => m.name)).toEqual(['Alice', 'you', expect.stringContaining('…')])
    expect(c.collectorThisRound).toBe('Alice')
    expect(c.youPayThisRound).toBe(true)
    expect(ctx.nextCircleEvent).toMatchObject({ kind: 'collect', date: '2026-12-08' })
    expect(json.length).toBeLessThan(14000)
  })

  it('works with no wallet connected', () => {
    const ctx = buildAssistantContext({ address: null, circles: [] })
    expect((ctx.user as any).walletConnected).toBe(false)
    expect(ctx.nextCircleEvent).toBeNull()
  })
})

describe('wallet errors', () => {
  it('times out a wallet that never answers', async () => {
    jest.useFakeTimers()
    const p = withTimeout(new Promise(() => {}), CONNECT_TIMEOUT_MS, 'connect')
    jest.advanceTimersByTime(CONNECT_TIMEOUT_MS + 1)
    await expect(p).rejects.toBeInstanceOf(WalletTimeoutError)
    jest.useRealTimers()
  })

  it('explains a connect timeout with mainnet / Phantom testnet-mode guidance', () => {
    const msg = walletErrorMessage(new WalletTimeoutError('connect'), 'connect')
    expect(msg).toMatch(/Testnet Mode must be off/)
    expect(msg).toMatch(/mainnet/)
    expect(msg).toMatch(/Turn off Power saving mode/)
    // the Power saving tip comes before the force-stop advice
    expect(msg.indexOf('Power saving')).toBeLessThan(msg.indexOf('Force stop'))
    expect(msg).not.toMatch(/devnet/i)
  })

  it('maps MWA error codes', () => {
    expect(walletErrorMessage({ code: 'ERROR_WALLET_NOT_FOUND', message: 'x' })).toMatch(/No Solana wallet/)
    const cancelled = Object.assign(new Error('closed'), { code: 'ERROR_SESSION_CLOSED' })
    expect(walletErrorMessage(cancelled)).toMatch(/cancelled/)
    expect(walletErrorTitle(cancelled)).toBe('Connection cancelled')
    const declined = Object.assign(new Error('not signed'), { code: -3 })
    expect(walletErrorMessage(declined, 'sign')).toMatch(/Nothing was sent/)
    const refused = Object.assign(new Error('authorization request failed'), { code: -1 })
    expect(walletErrorMessage(refused)).toMatch(/cleared it/)
    const notSubmitted = Object.assign(new Error('x'), { code: -4 })
    expect(walletErrorMessage(notSubmitted, 'sign')).toMatch(/SOL for network fees/)
  })

  it('clears a stale authorization only when a stale token can be the cause', () => {
    expect(shouldResetAuthorization(Object.assign(new Error('auth'), { code: -1 }))).toBe(true)
    expect(shouldResetAuthorization(new WalletTimeoutError('connect'))).toBe(false)
    expect(shouldResetAuthorization(new WalletClosedError('connect'))).toBe(false)
    // a slow or abandoned signature keeps the user connected
    expect(shouldResetAuthorization(new WalletTimeoutError('sign'), 'sign')).toBe(false)
    expect(shouldResetAuthorization(new WalletClosedError('sign'), 'sign')).toBe(false)
    expect(shouldResetAuthorization(Object.assign(new Error('declined'), { code: -3 }))).toBe(false)
    expect(isUserCancel(Object.assign(new Error('x'), { code: 'ERROR_ASSOCIATION_CANCELLED' }))).toBe(true)
  })

  it('never claims nothing was sent when the wallet closed mid-signature', () => {
    expect(walletErrorMessage(new WalletClosedError('sign'), 'sign')).toMatch(/check your wallet activity/)
    expect(walletErrorMessage(new WalletTimeoutError('sign'), 'sign')).toMatch(/check your wallet activity/)
  })
})
