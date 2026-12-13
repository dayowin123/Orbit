import {
  clockTime,
  durationLabel,
  entryOpen,
  newPredictionAlerts,
  openRoundOf,
  PRED_DURATIONS,
  PredRound,
  rememberSeen,
  resultView,
  roundTimes,
  SOLO_WAITING,
  soloNotice,
} from '@/lib/predict'
import { addPaidMark, isRoundPaid, MARK_GRACE_MS, PaidMark, pruneMarks } from '@/lib/circle/paid-marks'
import { formatUsdCents } from '@/lib/pricing'
import { circleEventRow, upcomingCircleEvents } from '@/lib/circle/rounds'
import { describeEvent, hideMessage, mergeTombstones } from '@/lib/circle/sync'
import { routeForAppUrl } from '@/lib/deeplink'
import {
  actionCardText,
  actionToIntent,
  buildAssistantContext,
  fitContext,
  FULL_CONTEXT_CHARS,
  LEGACY_CONTEXT_CHARS,
  parseAiReply,
  pickCircle,
  suggestionChips,
} from '@/lib/ai'
import { migrateSettings } from '@/lib/settings'
import type { CirclePayment } from '@/lib/chain/payments'
import { keys, makeCircle } from './fixtures'

const [A, B, C] = keys
const T = 1_800_000_000

function round(over: Partial<PredRound> = {}): PredRound {
  return {
    id: 'round001',
    circleId: 'circle01',
    asset: 'btc',
    coin: 'sol',
    coingeckoId: 'bitcoin',
    createdAt: T,
    lock: T + 150,
    end: T + 300,
    status: 'open',
    pot: 0.05,
    potUsdc: 0,
    entries: [{ player: A, guess: 90000, stake: 0.05, stakeUsdc: 0, signature: 's1' }],
    settled: null,
    ...over,
  }
}

describe('Predict: 5 minute rounds', () => {
  it('offers 5 min first, with 15 min, 1 h, 2 h, 4 h and 24 h', () => {
    expect(PRED_DURATIONS.map((d) => d.id)).toEqual(['5m', '15m', '1h', '2h', '4h', '24h'])
  })
  it('locks halfway: 2.5 minutes to enter', () => {
    const t = roundTimes(T, 300)
    expect(t.lock - T).toBe(150)
    expect(entryOpen(t.lock, T + 140)).toBe(true)
    expect(entryOpen(t.lock, T + 146)).toBe(false)
    expect(durationLabel(round())).toBe('5 min')
  })
})

describe('Predict: one open round per Circle', () => {
  it('finds the open round (oldest first), none after the cutoff or once settled', () => {
    const a = round()
    const b = round({ id: 'round002', createdAt: T + 30, lock: T + 180, end: T + 360 })
    expect(openRoundOf([b, a], T + 60)?.id).toBe('round001')
    expect(openRoundOf([a], T + 149)).toBeNull()
    expect(openRoundOf([round({ status: 'settled' })], T + 10)).toBeNull()
    expect(openRoundOf(undefined, T)).toBeNull()
  })
  it('says a solo round returns the stake while entries are open', () => {
    expect(soloNotice(round(), T + 10)).toBe(SOLO_WAITING)
    expect(SOLO_WAITING).toBe('Waiting for others to join, a solo round returns your stake')
    const two = round({
      entries: [...round().entries, { player: B, guess: 91000, stake: 0.05, stakeUsdc: 0, signature: 's2' }],
    })
    expect(soloNotice(two, T + 10)).toBeNull()
    expect(soloNotice(round(), T + 200)).toBeNull()
  })
})

describe('Predict: new round alerts', () => {
  const names = (id: string) => (id === 'circle01' ? 'Family' : null)
  const at = () => '2:35 PM'
  it('announces open rounds the user has not joined, once', () => {
    const alerts = newPredictionAlerts([round()], [], B, names, T + 10, at)
    expect(alerts).toHaveLength(1)
    expect(alerts[0].title).toBe('New prediction in Family: BTC in 5 min. Join before 2:35 PM')
    expect(alerts[0].path).toBe('circle/circle01?tab=predict&round=round001')
    expect(newPredictionAlerts([round()], ['round001'], B, names, T + 10, at)).toHaveLength(0)
  })
  it('skips rounds the user started or joined, closed rounds and unknown Circles', () => {
    expect(newPredictionAlerts([round()], [], A, names, T + 10, at)).toHaveLength(0)
    expect(newPredictionAlerts([round()], [], B, names, T + 149, at)).toHaveLength(0)
    expect(newPredictionAlerts([round({ circleId: 'other001' })], [], B, names, T + 10, at)).toHaveLength(0)
  })
  it('remembers what it has seen, capped', () => {
    expect(rememberSeen(['x'], [round()])).toEqual(['x', 'round001'])
    expect(rememberSeen(['a', 'b', 'c'], [round()], 2)).toEqual(['c', 'round001'])
  })
  it('formats the cutoff on the phone clock', () => {
    expect(clockTime(Date.UTC(2026, 11, 13, 14, 35) / 1000, 'en-US', 'UTC')).toBe('2:35 PM')
  })
  it('opens the round from the notification link', () => {
    expect(routeForAppUrl('teza8://circle/circle01?tab=predict&round=round001')).toBe(
      '/circle/circle01?tab=predict&round=round001',
    )
    expect(routeForAppUrl('teza8://circle/circle01?tab=evil&x=1')).toBe('/circle/circle01')
  })
})

describe('Predict: result card', () => {
  const nameOf = (a: string) => (a === A ? 'Sam' : a === B ? 'Demo2' : 'Kay')
  it('winner, their guess, final price, payout and explorer link', () => {
    const r = round({
      status: 'settled',
      settled: { kind: 'paid', priceUsd: 90500, winners: [B], signature: 'pay1' },
      result: {
        kind: 'paid',
        reason: 'closest',
        priceUsd: 90500,
        winners: [{ player: B, guess: 90400, amount: 0.15 }],
        refunds: [],
        pot: 0.15,
        signature: 'pay1',
      },
    })
    const v = resultView(r, nameOf)!
    expect(v.headline).toBe('Demo2 won 0.15 SOL')
    expect(v.lines).toContain('Final BTC price $90,500.00 (CoinGecko)')
    expect(v.lines).toContain('Demo2 guessed $90,400.00 and won 0.15 SOL')
    expect(v.explorerSignature).toBe('pay1')
  })
  it('a refund says why', () => {
    const r = round({ status: 'settled', settled: { kind: 'refund', priceUsd: null, winners: [], signature: 'ref1' } })
    const v = resultView(r, nameOf)!
    expect(v.headline).toBe('Stake returned')
    expect(v.lines[0]).toMatch(/Nobody else joined/)
    expect(v.lines[1]).toBe('Sam got 0.05 SOL back.')
  })
  it('works with an older server (no result field) and ties', () => {
    const r = round({
      status: 'settled',
      pot: 0.1,
      entries: [
        { player: A, guess: 1, stake: 0.05, stakeUsdc: 0, signature: 's1' },
        { player: B, guess: 1, stake: 0.05, stakeUsdc: 0, signature: 's2' },
      ],
      settled: { kind: 'paid', priceUsd: 1, winners: [A, B], signature: 'p' },
    })
    const v = resultView(r, nameOf)!
    expect(v.headline).toBe('2 winners split 0.1 SOL')
    expect(v.lines).toContain('Tie: the pot was split evenly.')
    expect(resultView(round(), nameOf)).toBeNull()
  })
})

describe('Circles: Pay now disappears once paid, cents formatting', () => {
  const pay = (over: Partial<CirclePayment>): CirclePayment => ({
    round: 1,
    payer: A,
    recipient: B,
    token: 'USDC',
    mint: null,
    amountRaw: 100000n,
    decimals: 6,
    usdValue: 0.1,
    priceUsd: 1,
    quotedAt: 0,
    signature: 'sig1',
    blockTime: null,
    ...over,
  })
  const mark: PaidMark = { circleId: 'c1', round: 1, payer: A, signature: 'sig1', at: 1_000_000 }
  it('paid on chain, or signed moments ago on this phone', () => {
    expect(isRoundPaid('c1', 1, A, [pay({})], [], 0)).toBe(true)
    expect(isRoundPaid('c1', 1, A, [], [mark], 1_000_000 + 60_000)).toBe(true)
    expect(isRoundPaid('c1', 1, A, undefined, [mark], 1_000_000 + MARK_GRACE_MS + 1)).toBe(false)
    expect(isRoundPaid('c1', 1, A, [pay({ round: 9 })], [mark], 1_000_000 + MARK_GRACE_MS + 1)).toBe(true)
    expect(isRoundPaid('c1', 2, A, [], [mark], 1_000_000)).toBe(false)
  })
  it('keeps one mark per round and drops old ones', () => {
    const list = addPaidMark([mark], { ...mark, signature: 'sig2', at: 1_000_500 }, 1_000_600)
    expect(list).toHaveLength(1)
    expect(list[0].signature).toBe('sig2')
    expect(pruneMarks(list, 1_000_500 + 4 * 86_400_000)).toHaveLength(0)
  })
  it('formats shares as $0.10, not $0.1000 or $0.1', () => {
    expect(formatUsdCents(0.1)).toBe('$0.10')
    expect(formatUsdCents(1250)).toBe('$1,250.00')
    const now = new Date('2026-12-11T12:00:00Z')
    const c = makeCircle({ name: 'Demo', startDate: '2026-12-12', members: [B, A], amountUsd: 0.1 })
    const row = circleEventRow(upcomingCircleEvents([c], A, now)[0], now)
    expect(row.title).toBe('Pay $0.10 to Demo')
    expect(row.subtitle).toBe('Round 1 · $0.10 share · tomorrow')
    const msg = describeEvent({ kind: 'added', circle: c, by: B }, () => 'Demo2')
    expect(msg.body).toContain('a $0.10 weekly Circle')
  })
})

describe('Circles: delete sticks across a reinstall', () => {
  it('signs the same text the Worker checks', () => {
    expect(hideMessage('fam00001', A, 123)).toBe(`Teza8: delete Circle fam00001 for ${A} at 123`)
  })
  it('adds the server tombstones to the local list', () => {
    expect(mergeTombstones(['aaa111'], ['bbb222', 'aaa111', 'BAD!', 5])).toEqual(['aaa111', 'bbb222'])
    expect(mergeTombstones(['aaa111'], undefined)).toEqual(['aaa111'])
  })
})

describe('Settings: switches removed', () => {
  it('drops the old notification and widget switches', () => {
    const s = migrateSettings(
      { notifications: false, moneyAlerts: false, widgetShowBalance: false, widgetShowCircle: false },
      { proxyUrl: 'https://p', voiceReplies: true, name: '', avatarId: null, namePrompted: false },
    )
    for (const k of ['notifications', 'moneyAlerts', 'widgetShowBalance', 'widgetShowCircle'])
      expect(s).not.toHaveProperty(k)
  })
})

describe('Ask: actions', () => {
  it('maps every new action to an intent and drops junk', () => {
    expect(actionToIntent({ type: 'navigate', screen: 'wallet' })).toEqual({ type: 'navigate', screen: 'wallet' })
    expect(actionToIntent({ type: 'navigate', screen: 'nope' })).toBeNull()
    expect(actionToIntent({ type: 'create_circle', name: 'Family', amountUsd: 20, cadence: 'biweekly' })).toEqual({
      type: 'create_circle',
      name: 'Family',
      amountUsd: 20,
      cadence: 'biweekly',
    })
    expect(actionToIntent({ type: 'create_circle', name: '', amountUsd: 20 })).toBeNull()
    expect(actionToIntent({ type: 'move_to_teza8', token: 'usdc', amount: 5 })).toEqual({
      type: 'move_to_teza8',
      token: 'USDC',
      amount: 5,
    })
    expect(actionToIntent({ type: 'move_to_teza8', token: 'BONK' })).toBeNull()
    expect(actionToIntent({ type: 'start_prediction', asset: 'btc', duration: '5m', guessUsd: 90000 })).toEqual({
      type: 'start_prediction',
      asset: 'btc',
      duration: '5m',
      guessUsd: 90000,
    })
    expect(actionToIntent({ type: 'join_prediction', circle: 'Fam' })).toEqual({
      type: 'join_prediction',
      circle: 'Fam',
    })
    expect(parseAiReply({ reply: 'ok', action: { type: 'navigate', screen: 'circles' } }).intent).toEqual({
      type: 'navigate',
      screen: 'circles',
    })
  })
  it('every money action has a confirm card', () => {
    expect(actionCardText({ type: 'move_to_teza8', token: 'SOL', amount: 0.5 })?.money).toBe(true)
    expect(actionCardText({ type: 'start_prediction', asset: 'btc' })?.money).toBe(true)
    expect(actionCardText({ type: 'join_prediction' })?.money).toBe(true)
    expect(actionCardText({ type: 'pay_circle' })?.money).toBe(true)
    expect(actionCardText({ type: 'send', amount: 1, token: 'USDC', to: 'Sam' })?.money).toBe(true)
    expect(actionCardText({ type: 'create_circle', name: 'F', amountUsd: 20, cadence: 'weekly' })?.title).toBe(
      'Create Circle "F"',
    )
    expect(actionCardText({ type: 'navigate', screen: 'wallet' })).toBeNull()
  })
  it('picks the Circle an action means', () => {
    const fam = makeCircle({ id: 'fam0000001', name: 'Family', members: [A, B] })
    const work = makeCircle({ id: 'work000001', name: 'Work', members: [A, C] })
    expect(pickCircle([fam], A)).toEqual({ circle: fam })
    expect(pickCircle([fam, work], A, 'work circle')).toEqual({ circle: work })
    expect(pickCircle([fam, work], A, undefined, ['work000001'])).toEqual({ circle: work })
    expect('error' in pickCircle([fam, work], A)).toBe(true)
    expect('error' in pickCircle([], A)).toBe(true)
  })
})

describe('Ask: context and chips', () => {
  const now = new Date('2026-12-13T12:00:00Z')
  const c = makeCircle({ id: 'demo000001', name: 'Demo', startDate: '2026-12-13', members: [B, A], amountUsd: 0.1 })
  it('suggests what the user owes and an open prediction to join', () => {
    const chips = suggestionChips({
      me: A,
      circles: [c],
      names: { [B]: 'Demo2' },
      predictions: [
        round({
          circleId: c.id,
          lock: Math.floor(now.getTime() / 1000) + 100,
          entries: [{ player: C, guess: 1, stake: 0.05, stakeUsdc: 0, signature: 's9' }],
        }),
      ],
      now,
    })
    expect(chips[0]).toMatchObject({ label: 'You owe Demo2 $0.10', prompt: 'Pay my Demo share' })
    // At most one personal chip (round 13 fix): the open prediction shows once the share was just asked.
    expect(chips.filter((x) => x.group === 'personal').length).toBe(1)
    expect(chips.length).toBeLessThanOrEqual(4)
    const next = suggestionChips({
      me: A,
      circles: [c],
      names: { [B]: 'Demo2' },
      predictions: [
        round({
          circleId: c.id,
          lock: Math.floor(now.getTime() / 1000) + 100,
          entries: [{ player: C, guess: 1, stake: 0.05, stakeUsdc: 0, signature: 's9' }],
        }),
      ],
      recent: ['Pay my Demo share'],
      now,
    })
    expect(next.some((x) => x.label === 'Join BTC prediction')).toBe(true)
    const paid = suggestionChips({
      me: A,
      circles: [c],
      names: { [B]: 'Demo2' },
      payments: {
        [c.id]: [
          {
            round: 1,
            payer: A,
            recipient: B,
            token: 'USDC',
            mint: null,
            amountRaw: 1n,
            decimals: 6,
            usdValue: 0.1,
            priceUsd: 1,
            quotedAt: 0,
            signature: 'x',
            blockTime: null,
          },
        ],
      },
      now,
    })
    expect(paid.some((x) => x.label.startsWith('You owe'))).toBe(false)
  })
  it('knows the Teza8 Wallet, upcoming dues, payment history and activity', () => {
    const ctx = buildAssistantContext({
      address: A,
      userName: 'bromo',
      showFullAddress: true,
      circles: [c],
      names: { [B]: 'Demo2' },
      teza8Wallet: { address: C, valueUsd: 4.2, holdings: [{ symbol: 'SOL', amount: 0.02, valueUsd: 4.2 }] },
      activity: [
        {
          kind: 'sent',
          direction: 'out',
          symbol: 'SOL',
          amount: 0.01,
          time: 1_765_000_000,
          counterpart: B,
          wallet: 'phantom',
        },
      ],
      now,
    }) as any
    expect(ctx.user.phantomAddress).toBe(A)
    expect(ctx.teza8Wallet.valueUsd).toBe(4.2)
    expect(ctx.circles[0].yourUpcomingDues[0]).toMatchObject({ round: 1, usd: 0.1, to: 'Demo2' })
    expect(ctx.recentActivity[0]).toMatchObject({ what: 'sent', with: 'Demo2', wallet: 'Phantom' })
    expect(Array.isArray(ctx.circles[0].paymentHistory)).toBe(true)
    expect(ctx.settings).toBeNull()
  })
  it('fits a big context, and the legacy size for older Workers', () => {
    const big = { a: 'x'.repeat(100), recentActivity: 'y'.repeat(30_000), circles: [] }
    expect(JSON.stringify(fitContext(big, FULL_CONTEXT_CHARS)).length).toBeLessThan(22_000)
    const mid = { a: 'x', contacts: 'z'.repeat(15_000) }
    expect(JSON.stringify(fitContext(mid, LEGACY_CONTEXT_CHARS)).length).toBeLessThanOrEqual(LEGACY_CONTEXT_CHARS)
  })
})
