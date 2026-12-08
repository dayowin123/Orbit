import {
  buildJoinMemo,
  buildNewRoundMemo,
  ESCROW_MIN_LAMPORTS,
  FEE_TIP_LAMPORTS,
  guessToString,
  newRoundId,
  roundTimes,
  stakeToRaw,
  timeLeft,
  tipFor,
} from '@/lib/predict'

describe('prediction rounds', () => {
  it('builds memos the Worker parses', () => {
    expect(
      buildNewRoundMemo({
        id: 'abc12345',
        circleId: 'circle01',
        asset: 'btc',
        lock: 1800001800,
        end: 1800003600,
        guess: 47667,
      }),
    ).toBe('orbit:p1 new id=abc12345 c=circle01 a=btc lock=1800001800 end=1800003600 g=47667')
    expect(buildJoinMemo('abc12345', 182.4567)).toBe('orbit:p1 join id=abc12345 g=182.4567')
    expect(guessToString(47900.5)).toBe('47900.5')
    expect(() => guessToString(0)).toThrow()
  })
  it('closes guesses halfway', () => {
    expect(roundTimes(1000, 3600)).toEqual({ lock: 2800, end: 4600 })
  })
  it('round ids are 8 safe characters', () => {
    expect(newRoundId()).toMatch(/^[a-z0-9]{8}$/)
  })
  it('parses stakes in USDC base units with limits', () => {
    expect(stakeToRaw('5')).toBe(5_000_000n)
    expect(stakeToRaw('$0.25')).toBe(250_000n)
    expect(() => stakeToRaw('0.05')).toThrow()
    expect(() => stakeToRaw('abc')).toThrow()
  })
  it('tops up a new escrow, then only adds the payout fee', () => {
    expect(tipFor(0n)).toBe(ESCROW_MIN_LAMPORTS + FEE_TIP_LAMPORTS)
    expect(tipFor(5_000_000n)).toBe(FEE_TIP_LAMPORTS)
  })
  it('formats time left', () => {
    expect(timeLeft(3725, 0)).toBe('1h 2m')
    expect(timeLeft(65, 0)).toBe('1m 5s')
  })
})
