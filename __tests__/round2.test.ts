import { ALL_AVATARS, AVATAR_COUNT, avatarForAddress, avatarSpec, resolveAvatar } from '@/lib/avatars'
import { chartGeometry, formatChartTime, nearestIndex, Point, RANGES, thin, withLivePoint } from '@/lib/chart'
import { convert, ConvertSide, formatConverted, parseAmount, priceRequest, rate } from '@/lib/convert'
import { dayPart, greeting } from '@/lib/greeting'
import { makeRpcFetch } from '@/lib/rpc'
import { cleanName, LEGACY_WALLET_KEYS, migrateCircles, migrateSettings, Settings } from '@/lib/settings'
import { RPC_FALLBACK_URL, RPC_URL, SOLANA_CHAIN } from '@/lib/config'
import { keys } from './fixtures'

const DEFAULTS: Settings = {
  proxyUrl: 'https://proxy.example',
  notifications: true,
  voiceReplies: true,
  name: '',
  avatarId: null,
  namePrompted: false,
  widgetShowBalance: true,
  widgetShowCircle: true,
  nudges: true,
  moneyAlerts: true,
}

describe('mainnet only', () => {
  it('uses the mainnet chain id and keyless public RPCs', () => {
    expect(SOLANA_CHAIN).toBe('solana:mainnet')
    expect(RPC_URL).toBe('https://api.mainnet-beta.solana.com')
    expect(RPC_FALLBACK_URL).toBe('https://solana-rpc.publicnode.com')
  })

  it('drops the old network and widget coin settings and keeps everything else', () => {
    const s = migrateSettings(
      {
        network: 'devnet',
        widgetCoin: 'bitcoin',
        proxyUrl: 'https://mine.dev',
        notifications: false,
        voiceReplies: false,
        widgetShowBalance: false,
      },
      DEFAULTS,
    )
    expect(s).toEqual({
      ...DEFAULTS,
      proxyUrl: 'https://mine.dev',
      notifications: false,
      voiceReplies: false,
      widgetShowBalance: false,
    })
    expect(s).not.toHaveProperty('network')
    expect(s).not.toHaveProperty('widgetCoin')
    expect(migrateSettings(null, DEFAULTS)).toEqual(DEFAULTS)
    // live Home charts are always on now; the old toggle is dropped
    expect(migrateSettings({ liveCharts: false }, DEFAULTS)).not.toHaveProperty('liveCharts')
    expect(migrateSettings('garbage', DEFAULTS)).toEqual(DEFAULTS)
  })

  it('moves stored devnet Circles to mainnet without touching their data', () => {
    const old = [
      {
        id: 'abc123xyz0',
        name: 'Fam',
        amountUsd: 10,
        cadence: 'weekly',
        startDate: '2026-12-07',
        members: keys,
        network: 'devnet',
      },
    ]
    const [c] = migrateCircles(old)
    expect(c.network).toBe('mainnet')
    expect(c).toMatchObject({ id: 'abc123xyz0', amountUsd: 10, members: keys })
    expect(migrateCircles({})).toEqual([])
    expect(migrateCircles([null, 3, { id: 'x' }])).toHaveLength(1)
  })

  it('lists the old wallet authorization keys to delete, never the current mainnet key', () => {
    expect(LEGACY_WALLET_KEYS).toEqual(
      expect.arrayContaining(['orbit.mwa.auth.devnet.v1', 'orbit.mwa.auth.mainnet.v1', 'orbit.mwa.auth.devnet.v2']),
    )
    expect(LEGACY_WALLET_KEYS).not.toContain('orbit.mwa.auth.mainnet.v2')
  })
})

describe('RPC fallback', () => {
  const ok = { status: 200, ok: true }
  const limited = { status: 429, ok: false }
  const noSleep = async () => {}

  it('uses the primary when it answers', async () => {
    const calls: string[] = []
    const f = makeRpcFetch(['a', 'b'], async (u: string) => (calls.push(u), ok), { sleep: noSleep })
    expect(await f('a', {})).toBe(ok)
    expect(calls).toEqual(['a'])
  })

  it('falls back on 429, 5xx and network errors, then retries after a backoff', async () => {
    const calls: string[] = []
    const answers: Record<string, any[]> = { a: [limited, limited], b: [new Error('offline'), ok] }
    const f = makeRpcFetch(
      ['a', 'b'],
      async (u: string) => {
        calls.push(u)
        const r = answers[u].shift()
        if (r instanceof Error) throw r
        return r
      },
      { sleep: noSleep },
    )
    expect(await f('a', {})).toBe(ok)
    expect(calls).toEqual(['a', 'b', 'a', 'b'])
  })

  it('returns the last rate-limit response when every endpoint is busy', async () => {
    const f = makeRpcFetch(['a', 'b'], async () => limited, { sleep: noSleep })
    expect((await f('a', {})).status).toBe(429)
  })

  it('throws when every endpoint is unreachable', async () => {
    const f = makeRpcFetch(
      ['a'],
      async () => {
        throw new Error('down')
      },
      { sleep: noSleep },
    )
    await expect(f('a', {})).rejects.toThrow('down')
  })
})

describe('greeting', () => {
  const at = (h: number) => new Date(2026, 11, 6, h, 30)
  it('follows the local time of day', () => {
    expect(dayPart(at(5))).toBe('morning')
    expect(dayPart(at(11))).toBe('morning')
    expect(dayPart(at(12))).toBe('afternoon')
    expect(dayPart(at(16))).toBe('afternoon')
    expect(dayPart(at(17))).toBe('evening')
    expect(dayPart(at(2))).toBe('evening')
  })
  it('uses the name without @, or no name', () => {
    expect(greeting(at(9), 'bromo981')).toBe('Good morning, bromo981')
    expect(greeting(at(14), '@bromo981')).toBe('Good afternoon, bromo981')
    expect(greeting(at(21), '')).toBe('Good evening')
    expect(greeting(at(21), '   ')).toBe('Good evening')
    expect(cleanName('@@  a very long name that keeps going on  ')).toHaveLength(24)
  })
})

describe('avatars', () => {
  it('has 30 deterministic, distinct pictures', () => {
    expect(AVATAR_COUNT).toBe(30)
    expect(ALL_AVATARS).toHaveLength(30)
    const specs = ALL_AVATARS.map((i) => JSON.stringify(avatarSpec(i)))
    expect(new Set(specs).size).toBe(30)
    expect(JSON.stringify(avatarSpec(7))).toBe(specs[7])
    expect(new Set(ALL_AVATARS.map((i) => avatarSpec(i).bg)).size).toBeGreaterThanOrEqual(28)
    expect(avatarSpec(3).kind).toBe('critter')
    expect(avatarSpec(20).kind).toBe('planet')
  })
  it('draws only inside the 64x64 canvas with real colours', () => {
    for (const i of ALL_AVATARS) {
      for (const s of avatarSpec(i).shapes) {
        if (s.t === 'rect') {
          expect(s.x).toBeGreaterThanOrEqual(0)
          expect(s.x + s.w).toBeLessThanOrEqual(64)
        }
        if (s.t !== 'ring') expect(s.fill).toMatch(/^#[0-9A-F]{6}$/i)
      }
    }
  })
  it('derives a stable default from the wallet and prefers the user pick', () => {
    const a = avatarForAddress(keys[0])
    expect(a).toBe(avatarForAddress(keys[0]))
    expect(a).toBeGreaterThanOrEqual(0)
    expect(a).toBeLessThan(30)
    expect(new Set(keys.map(avatarForAddress)).size).toBeGreaterThan(1)
    expect(resolveAvatar(null, keys[0])).toBe(a)
    expect(resolveAvatar(12, keys[0])).toBe(12)
    expect(resolveAvatar(99, keys[0])).toBe(a)
    expect(migrateSettings({ avatarId: 31 }, DEFAULTS).avatarId).toBeNull()
    expect(migrateSettings({ avatarId: 4, name: '@bromo981' }, DEFAULTS)).toMatchObject({
      avatarId: 4,
      name: 'bromo981',
    })
  })
})

describe('converter', () => {
  const usdc: ConvertSide = { kind: 'coin', id: 'usd-coin', symbol: 'usdc', name: 'USD Coin' }
  const sol: ConvertSide = { kind: 'coin', id: 'solana', symbol: 'sol', name: 'Solana' }
  const usd: ConvertSide = { kind: 'fiat', code: 'usd' }
  const eur: ConvertSide = { kind: 'fiat', code: 'eur' }
  const table = {
    'usd-coin': { usd: 1, eur: 0.92 },
    solana: { usd: 62.5, eur: 57.5 },
    bitcoin: { usd: 50_000, eur: 46_000 },
  }

  it('asks for both sides in one /simple/price call', () => {
    expect(priceRequest(usdc, sol)).toEqual({ ids: ['solana', 'usd-coin'], vs: ['usd'] })
    expect(priceRequest(sol, eur)).toEqual({ ids: ['solana'], vs: ['eur', 'usd'] })
    expect(priceRequest(usd, eur)).toEqual({ ids: ['bitcoin'], vs: ['eur', 'usd'] })
  })

  it('converts coin to coin, coin to currency, currency to coin and currency to currency', () => {
    expect(convert(1, usdc, sol, table)).toBeCloseTo(0.016, 6)
    expect(convert(2, sol, usd, table)).toBe(125)
    expect(convert(2, sol, eur, table)).toBe(115)
    expect(convert(115, eur, sol, table)).toBe(2)
    expect(convert(46_000, eur, usd, table)).toBeCloseTo(50_000, 6)
    expect(rate(sol, sol, table)).toBe(1)
    expect(convert(1, { kind: 'coin', id: 'nope', symbol: 'x', name: 'x' }, usd, table)).toBeNull()
    expect(convert(-1, sol, usd, table)).toBeNull()
  })

  it('parses and formats amounts', () => {
    expect(parseAmount('1,000.5')).toBe(1000.5)
    expect(parseAmount('0,25')).toBe(0.25)
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('abc')).toBeNull()
    expect(formatConverted(0.016)).toBe('0.016')
    expect(formatConverted(125)).toBe('125')
    expect(formatConverted(1234.5678)).toBe('1,234.57')
    expect(formatConverted(0.0000018801)).toBe('0.0000018801')
    expect(formatConverted(null)).toBe('—')
  })
})

describe('live chart', () => {
  const series: Point[] = Array.from({ length: 300 }, (_, i) => [1_000_000 + i * 300_000, 100 + Math.sin(i / 10) * 5])

  it('defines the four ranges with the 60 s refresh on 1D', () => {
    expect(RANGES.map((r) => [r.value, r.days])).toEqual([
      ['1D', 1],
      ['7D', 7],
      ['1M', 30],
      ['1Y', 365],
    ])
    expect(RANGES[0].refreshMs).toBe(60_000)
  })

  it('thins long series and keeps the ends', () => {
    const t = thin(series, 50)
    expect(t).toHaveLength(50)
    expect(t[0]).toEqual(series[0])
    expect(t[49]).toEqual(series[299])
  })

  it('appends the live price only when it is newer', () => {
    const last = series[series.length - 1][0]
    expect(withLivePoint(series, { price: 101, at: last + 1000 })).toHaveLength(301)
    expect(withLivePoint(series, { price: 101, at: last - 1 })).toHaveLength(300)
    expect(withLivePoint(series, null)).toBe(series)
  })

  it('maps prices into the box and scrubs to the nearest point', () => {
    const g = chartGeometry(series, 300, 200)!
    expect(g.xs[0]).toBe(0)
    expect(g.xs[g.xs.length - 1]).toBe(300)
    for (const y of g.ys) {
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(200)
    }
    expect(g.line.startsWith('M0.0 ')).toBe(true)
    expect(nearestIndex(g.xs, -5)).toBe(0)
    expect(nearestIndex(g.xs, 1e6)).toBe(g.xs.length - 1)
    const mid = nearestIndex(g.xs, 150)
    expect(Math.abs(g.xs[mid] - 150)).toBeLessThanOrEqual(300 / (g.xs.length - 1))
    expect(chartGeometry([[1, 2]], 300, 200)).toBeNull()
    expect(typeof formatChartTime(series[0][0], '1Y')).toBe('string')
  })
})
