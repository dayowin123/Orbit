import { appUrl, isAppUrl, routeForAppUrl } from '@/lib/deeplink'

describe('deep links (teza8:// with legacy orbit://)', () => {
  it('builds teza8:// links', () => {
    expect(appUrl('circle/abc123')).toBe('teza8://circle/abc123')
    expect(appUrl('/coin/bitcoin')).toBe('teza8://coin/bitcoin')
  })
  it('accepts both schemes and nothing else', () => {
    expect(isAppUrl('teza8://circle/x')).toBe(true)
    expect(isAppUrl('orbit://circle/x')).toBe(true)
    expect(isAppUrl('ORBIT://circle/x')).toBe(true)
    expect(isAppUrl('https://example.com/circle/x')).toBe(false)
    expect(isAppUrl('evil://circle/x')).toBe(false)
  })
  it('maps notification links to routes', () => {
    expect(routeForAppUrl('teza8://circle/abc123')).toBe('/circle/abc123')
    expect(routeForAppUrl('orbit://circle/abc123')).toBe('/circle/abc123')
    expect(routeForAppUrl('orbit://coin/bitcoin')).toBe('/coin/bitcoin')
    expect(routeForAppUrl('teza8:///token/So11111111111111111111111111111111111111112')).toBe(
      '/token/So11111111111111111111111111111111111111112',
    )
    expect(routeForAppUrl('teza8://circles')).toBe('/circles')
    expect(routeForAppUrl('teza8://circle/new')).toBe('/circle/new')
    expect(routeForAppUrl('teza8://circlesx')).toBeNull()
    expect(routeForAppUrl('teza8://join?v=2&d=x')).toBeNull()
    expect(routeForAppUrl('https://x.workers.dev/circle/abc')).toBeNull()
  })
})
