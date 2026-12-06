import { matchContact, normalizeToken, parseAmount, parseIntent } from '@/lib/intents'

describe('intent parser', () => {
  it.each([
    ['How much is my wallet worth?', { type: 'wallet_worth' }],
    ["what's my balance", { type: 'wallet_worth' }],
    ['portfolio', { type: 'wallet_worth' }],
    ['What is the price of SOL?', { type: 'price', token: 'SOL' }],
    ['price of seeker', { type: 'price', token: 'SKR' }],
    ['how much is bitcoin', { type: 'price', token: 'BTC' }],
    ['bonk price', { type: 'price', token: 'BONK' }],
    ['When is my circle payout?', { type: 'circle_payout' }],
    ['when do I collect', { type: 'circle_payout' }],
    ['when is my family circle payout', { type: 'circle_payout', circle: 'family' }],
    ['Pay my circle', { type: 'pay_circle' }],
    ['pay my family circle', { type: 'pay_circle', circle: 'family' }],
    ['make my contribution', { type: 'pay_circle' }],
    ['Send 5 USDC to Sam', { type: 'send', amount: 5, token: 'USDC', to: 'sam' }],
    ['send twenty five dollars to aunt maria', { type: 'send', amount: 25, token: 'USDC', to: 'aunt maria' }],
    ['transfer 2.5 usdc to alex', { type: 'send', amount: 2.5, token: 'USDC', to: 'alex' }],
    ['send 0.1 sol to alex', { type: 'send', amount: 0.1, token: 'SOL', to: 'alex' }],
    ['send 10 tether to sam', { type: 'send', amount: 10, token: 'USDT', to: 'sam' }],
    ['pay my circle in sol', { type: 'pay_circle', token: 'SOL' }],
    ['pay my family circle with bitcoin', { type: 'pay_circle', circle: 'family', token: 'BTC' }],
    ['price of litecoin', { type: 'price', token: 'LTC' }],
    ['help', { type: 'help' }],
  ])('%s', (text, expected) => {
    expect(parseIntent(text)).toEqual(expected)
  })

  it('returns unknown for gibberish', () => {
    expect(parseIntent('banana phone').type).toBe('unknown')
    expect(parseIntent('   ').type).toBe('unknown')
  })

  it('parses amounts', () => {
    expect(parseAmount('one hundred')).toBe(100)
    expect(parseAmount('two thousand five hundred')).toBe(2500)
    expect(parseAmount('1,000')).toBe(1000)
    expect(parseAmount('forty-two')).toBe(42)
    expect(parseAmount('lots')).toBeNull()
  })

  it('normalizes tokens', () => {
    expect(normalizeToken('Solana')).toBe('SOL')
    expect(normalizeToken('$wif')).toBe('WIF')
  })

  it('matches contacts', () => {
    const cs = [{ name: 'Sam Rivera' }, { name: 'Alex' }, { name: 'Alexandra' }]
    expect(matchContact('alex', cs)).toEqual([{ name: 'Alex' }])
    expect(matchContact('sam', cs)).toEqual([{ name: 'Sam Rivera' }])
    expect(matchContact('andra', cs)).toEqual([{ name: 'Alexandra' }])
    expect(matchContact('', cs)).toEqual([])
  })
})
