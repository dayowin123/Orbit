import {
  baseUnitsToDecimal,
  checkAmount,
  checkRecipient,
  convertAmountText,
  decimalToBaseUnits,
  formatCoinBalance,
  formatUsdShort,
  maxSendableRaw,
  numberToDecimal,
  parseRecipient,
  recentMembers,
  sanitizeAmountInput,
  SOL_SEND_RESERVE_LAMPORTS,
  sendableCoins,
  solscanTxUrl,
  typedToBaseUnits,
} from '../lib/send'
import { allocation, sharePct } from '../lib/allocation'
import { qrRings, modulesPath, isFinder } from '../lib/qr-layout'
import { receivePose, sendPose, orbitPoint } from '../lib/send-motion'

const ME = 'GGMNq7vYkR3dT9wXe2bLp4sAuH8cJm5nFZyQoV1tHzPk'
const SOL_ADDR = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

describe('recipient', () => {
  it('reads a plain base58 address', () => {
    expect(parseRecipient(`  ${SOL_ADDR} `)).toEqual({ address: SOL_ADDR })
  })
  it('reads solana: links with amount, token and label', () => {
    expect(parseRecipient(`solana:${SOL_ADDR}?amount=0.5&spl-token=${USDC}&label=Mira%20K`)).toEqual({
      address: SOL_ADDR,
      amount: 0.5,
      splToken: USDC,
      label: 'Mira K',
    })
    expect(parseRecipient(`SOLANA:${SOL_ADDR}`)).toEqual({ address: SOL_ADDR })
  })
  it('ignores bad link parameters', () => {
    expect(parseRecipient(`solana:${SOL_ADDR}?amount=-1&spl-token=nope`)).toEqual({ address: SOL_ADDR })
  })
  it('rejects things that are not addresses', () => {
    expect(parseRecipient('')).toBeNull()
    expect(parseRecipient('hello')).toBeNull()
    expect(parseRecipient('0xabc')).toBeNull()
    expect(parseRecipient(`${SOL_ADDR}0`)).toBeNull()
    expect(parseRecipient('solana:')).toBeNull()
    expect(parseRecipient(null)).toBeNull()
  })
  it('checks the recipient and flags your own wallet', () => {
    expect(checkRecipient('', ME)).toEqual({ ok: false, error: 'Add who you are sending to' })
    expect(checkRecipient('abc', ME)).toEqual({ ok: false, error: 'That is not a Solana address' })
    expect(checkRecipient(SOL_ADDR, ME)).toEqual({ ok: true })
    expect(checkRecipient(ME, ME)).toEqual({ ok: true, warning: 'This is your own wallet' })
  })
})

describe('amounts', () => {
  it('cleans typed text', () => {
    expect(sanitizeAmountInput('1,5', 9)).toBe('1.5')
    expect(sanitizeAmountInput('00.1.2', 9)).toBe('0.12')
    expect(sanitizeAmountInput('.5', 9)).toBe('0.5')
    expect(sanitizeAmountInput('1.234567', 2)).toBe('1.23')
    expect(sanitizeAmountInput('abc12', 6)).toBe('12')
    expect(sanitizeAmountInput('7.', 0)).toBe('7')
  })
  it('converts decimals to base units exactly', () => {
    expect(decimalToBaseUnits('1.5', 6)).toBe(1_500_000n)
    expect(decimalToBaseUnits('0.000000001', 9)).toBe(1n)
    expect(decimalToBaseUnits('0.0000000019', 9)).toBe(1n)
    expect(decimalToBaseUnits('12', 0)).toBe(12n)
    expect(decimalToBaseUnits('', 6)).toBeNull()
    expect(decimalToBaseUnits('.', 6)).toBeNull()
    expect(decimalToBaseUnits('1e3', 6)).toBeNull()
  })
  it('formats base units back to text', () => {
    expect(baseUnitsToDecimal(1_500_000n, 6)).toBe('1.5')
    expect(baseUnitsToDecimal(5_700_000n, 9)).toBe('0.0057')
    expect(baseUnitsToDecimal(0n, 9)).toBe('0')
    expect(baseUnitsToDecimal(42n, 0)).toBe('42')
  })
  it('turns numbers into plain text without exponents, cut not rounded', () => {
    expect(numberToDecimal(0.0000001, 9)).toBe('0.0000001')
    expect(numberToDecimal(1.239, 2)).toBe('1.23')
    expect(numberToDecimal(0, 6)).toBe('0')
    expect(numberToDecimal(NaN, 6)).toBe('0')
  })
  it('keeps 0.001 SOL back on Max for SOL, nothing for tokens', () => {
    expect(SOL_SEND_RESERVE_LAMPORTS).toBe(1_000_000n)
    expect(maxSendableRaw(5_700_000n, true)).toBe(4_700_000n)
    expect(maxSendableRaw(900_000n, true)).toBe(0n)
    expect(maxSendableRaw(721_300n, false)).toBe(721_300n)
    expect(maxSendableRaw(0n, false)).toBe(0n)
  })
  it('checks the amount against the balance and the SOL reserve', () => {
    expect(checkAmount(null, 10n, false)).toEqual({ ok: false, error: 'Enter an amount' })
    expect(checkAmount(0n, 10n, false)).toEqual({ ok: false, error: 'Enter an amount' })
    expect(checkAmount(11n, 10n, false)).toEqual({ ok: false, error: 'More than your balance' })
    expect(checkAmount(10n, 10n, false)).toEqual({ ok: true })
    expect(checkAmount(5_000_000n, 5_700_000n, true)).toEqual({
      ok: false,
      error: 'Leave 0.001 SOL for network fees',
    })
    expect(checkAmount(4_700_000n, 5_700_000n, true)).toEqual({ ok: true })
    expect(checkAmount(maxSendableRaw(5_700_000n, true), 5_700_000n, true)).toEqual({ ok: true })
  })
  it('flips between coin and dollars', () => {
    expect(convertAmountText('0.004', 'coin', 56.95, 9)).toBe('0.22')
    expect(convertAmountText('0.23', 'usd', 56.95, 9)).toBe('0.00403863')
    expect(convertAmountText('', 'coin', 56.95, 9)).toBe('')
    expect(convertAmountText('1', 'coin', null, 9)).toBe('')
  })
  it('reads what was typed in either unit as base units', () => {
    expect(typedToBaseUnits('0.004', 'coin', 56.95, 9)).toBe(4_000_000n)
    expect(typedToBaseUnits('10', 'usd', 1, 6)).toBe(10_000_000n)
    expect(typedToBaseUnits('10', 'usd', null, 6)).toBeNull()
  })
  it('formats balances and dollar values', () => {
    expect(formatCoinBalance(0)).toBe('0')
    expect(formatCoinBalance(0.0057)).toBe('0.0057')
    expect(formatCoinBalance(0.72134)).toBe('0.7213')
    expect(formatCoinBalance(1204.336)).toBe('1,204.34')
    expect(formatCoinBalance(0.00000123)).toBe('0.0000012')
    expect(formatUsdShort(0.2278)).toBe('$0.23')
    expect(formatUsdShort(0.004)).toBe('<$0.01')
    expect(formatUsdShort(null)).toBe('$0.00')
    expect(formatUsdShort(1204.5)).toBe('$1,204.50')
  })
  it('links to Solscan', () => {
    expect(solscanTxUrl('abc')).toBe('https://solscan.io/tx/abc')
  })
})

describe('coins and quick picks', () => {
  it('always offers SOL and USDC, then held tokens by value', () => {
    const coins = sendableCoins([
      {
        mint: 'SOL',
        symbol: 'SOL',
        amount: 0.0057,
        amountRaw: '5700000',
        decimals: 9,
        coinId: 'solana',
        priceUsd: 57,
        valueUsd: 0.32,
      },
      {
        mint: 'SKRmint1111111111111111111111111111111111111',
        symbol: 'SKR',
        amount: 0.7213,
        amountRaw: '721300',
        decimals: 6,
        coinId: 'seeker',
        priceUsd: 0.008,
        valueUsd: 0.006,
      },
      { mint: 'nodecimals', symbol: 'X', amount: 3, coinId: null, priceUsd: null, valueUsd: null },
    ])
    expect(coins.map((c) => c.symbol)).toEqual(['SOL', 'USDC', 'SKR'])
    expect(coins[0].balanceRaw).toBe(5_700_000n)
    expect(coins[1]).toMatchObject({ mint: USDC, amount: 0, balanceRaw: 0n, decimals: 6 })
    expect(coins[2].balanceRaw).toBe(721_300n)
  })
  it('lists recent Circle members, newest Circle first, without you or repeats', () => {
    const circles = [{ members: [ME, 'a', 'b'] }, { members: ['c', ME, 'a'] }]
    expect(recentMembers(circles, ME)).toEqual(['c', 'a', 'b'])
    expect(recentMembers(circles, ME, 2)).toEqual(['c', 'a'])
  })
})

describe('profile allocation', () => {
  it('splits by dollar value with fixed SOL and USDC colours', () => {
    const s = allocation([
      { symbol: 'USDC', valueUsd: 0 },
      { symbol: 'SKR', valueUsd: 0.006 },
      { symbol: 'SOL', valueUsd: 0.3246 },
      { symbol: 'BONK', valueUsd: null },
    ])
    expect(s.map((x) => x.symbol)).toEqual(['SOL', 'SKR'])
    expect(s[0].color).toBe('#7B61FF')
    expect(s[0].share + s[1].share).toBeCloseTo(1)
    expect(allocation([])).toEqual([])
  })
  it('labels shares', () => {
    expect(sharePct(0.9818)).toBe('98%')
    expect(sharePct(0.018)).toBe('1.8%')
    expect(sharePct(0.0004)).toBe('<0.1%')
    expect(sharePct(0)).toBe('0%')
  })
})

describe('receive QR layout', () => {
  const size = 25
  const full = Array.from({ length: size }, () => Array.from({ length: size }, () => 1))
  it('skips finder squares and the logo hole, grouped centre-out', () => {
    const { rings } = qrRings(full, 5)
    const all = rings.flat()
    expect(all.some(([r, c]) => isFinder(r, c, size))).toBe(false)
    expect(all.some(([r, c]) => Math.abs(r - 12) <= 2 && Math.abs(c - 12) <= 2)).toBe(false)
    expect(rings[0]).toEqual([])
    expect(rings[3].length).toBeGreaterThan(0)
    expect(rings.length).toBe(13)
  })
  it('draws modules as one path', () => {
    expect(modulesPath([], 8)).toBe('')
    expect(modulesPath([[1, 2]], 10)).toMatch(/^M/)
  })
})

describe('send and receive icon poses', () => {
  it('rest at progress 1', () => {
    expect(sendPose(1)).toMatchObject({ ax: 0, ay: 0, ao: 1, ring: 1 })
    expect(receivePose(1)).toMatchObject({ ay: 0, ao: 1, top: 0, r1: 9, r2o: 0 })
  })
  it('send launches up-right then returns from lower-left', () => {
    const mid = sendPose(0.3)
    expect(mid.ax).toBeGreaterThan(0)
    expect(mid.ay).toBeLessThan(0)
    expect(mid.launching).toBe(true)
    const back = sendPose(0.6)
    expect(back.ax).toBeLessThan(0)
    expect(back.ay).toBeGreaterThan(0)
  })
  it('receive forms the 8 (violet ring linked under a lifted ring)', () => {
    const hold = receivePose(0.7)
    expect(hold.r2o).toBe(1)
    expect(hold.top).toBeLessThan(0)
    expect(hold.r2cy).toBeGreaterThan(hold.top)
  })
  it('orbit light stays on the ring', () => {
    const o = orbitPoint(0.37, 0, 9, 0)
    expect(Math.hypot(o.cx, o.cy)).toBeCloseTo(9)
  })
})
