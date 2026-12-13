/**
 * App deep links (pure, unit-tested). The app is Teza8 and opens teza8:// links. It also keeps
 * the legacy orbit:// scheme registered (app.json `scheme: ["teza8", "orbit"]`), because the
 * Worker's /join page and older invites, QR codes and notifications still use orbit://.
 */
export const APP_SCHEME = 'teza8'
export const LEGACY_SCHEMES = ['orbit'] as const
export const ACCEPTED_SCHEMES: readonly string[] = [APP_SCHEME, ...LEGACY_SCHEMES]

/** teza8://<path>, e.g. appUrl('circle/abc') -> teza8://circle/abc */
export function appUrl(path: string): string {
  return `${APP_SCHEME}://${path.replace(/^\/+/, '')}`
}

/** True for teza8://... and legacy orbit://... links. */
export function isAppUrl(url: string): boolean {
  const m = /^([a-z][a-z0-9+.-]*):\/\//i.exec(url.trim())
  return !!m && ACCEPTED_SCHEMES.includes(m[1].toLowerCase())
}

/**
 * In-app route for a circle/coin/token link (teza8:// or orbit://), or null for anything else.
 * Used for notification taps: teza8://circle/<id> -> /circle/<id>, teza8://circles -> /circles,
 * teza8://profile -> /profile (Money received alerts open the holdings).
 */
export function routeForAppUrl(url: string): string | null {
  if (!isAppUrl(url)) return null
  const rest = url.trim().replace(/^[a-z][a-z0-9+.-]*:\/+/i, '')
  if (/^circles\/?(?:[?#]|$)/.test(rest)) return '/circles'
  if (/^profile\/?(?:[?#]|$)/.test(rest)) return '/profile'
  const m = /^(circle|coin|token)\/([^/?#]+)(?:\/)?(\?[^#]*)?/.exec(rest)
  if (!m) return null
  // A prediction alert opens the round: teza8://circle/<id>?tab=predict&round=<roundId>
  if (m[1] === 'circle' && m[3]) {
    // Parsed by hand: React Native's URLSearchParams is incomplete on some versions.
    const q: Record<string, string> = {}
    for (const part of m[3].slice(1).split('&')) {
      const [k, v = ''] = part.split('=')
      if (k) q[k] = v
    }
    const keep: string[] = []
    if (q.tab === 'predict') keep.push('tab=predict')
    const round = q.round ?? ''
    if (/^[a-z0-9]{6,12}$/.test(round)) keep.push(`round=${round}`)
    if (keep.length) return `/circle/${m[2]}?${keep.join('&')}`
  }
  return `/${m[1]}/${m[2]}`
}
