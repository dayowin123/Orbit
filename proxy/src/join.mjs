// GET /join?v=2&d=<invite>: a small web page for Circle invites. Chat apps only make https links
// clickable, so Teza8 shares this link; the page opens the legacy orbit:// deep link (Teza8 still registers it), and
// offers the APK when Teza8 is not installed.

const APP_PACKAGE = 'com.dayowin.teza8'
export const DOWNLOAD_URL = 'https://github.com/dayowin123/Teza8/releases/latest'

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** "weekly", "every 2 weeks", "daily", "every 3 days" for the invite's cadence ('' when unknown). */
export function cadenceText(c) {
  if (c === 'weekly') return 'weekly'
  if (c === 'biweekly') return 'every 2 weeks'
  const m = typeof c === 'string' ? /^d([1-9]\d{0,2})$/.exec(c) : null
  const n = m ? Number(m[1]) : 0
  if (n === 1) return 'daily'
  if (n === 7) return 'weekly'
  if (n === 14) return 'every 2 weeks'
  return n >= 2 && n <= 365 ? `every ${n} days` : ''
}

/** Reads the Circle name and share from the invite payload; never throws. */
export function inviteSummary(d) {
  try {
    const b64 = d.replace(/-/g, '+').replace(/_/g, '/')
    const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
    const w = JSON.parse(decodeURIComponent(escape(atob(pad))))
    const name = String(w.n ?? '').slice(0, 60)
    const amount = Number(w.u ?? w.a)
    const cadence = cadenceText(w.c)
    const members = Array.isArray(w.p) ? w.p.length : 0
    return { name, amount: Number.isFinite(amount) ? amount : null, cadence, members }
  } catch {
    return null
  }
}

export function handleJoin(url) {
  const v = url.searchParams.get('v') || '2'
  const d = url.searchParams.get('d') || ''
  if (!/^[A-Za-z0-9_-]{8,4000}$/.test(d) || !/^\d{1,2}$/.test(v)) {
    return new Response('Invalid invite link', { status: 400, headers: { 'content-type': 'text/plain' } })
  }
  const info = inviteSummary(d)
  const deep = `orbit://join?v=${v}&d=${d}`
  const intent =
    `intent://join?v=${v}&d=${d}#Intent;scheme=orbit;package=${APP_PACKAGE};` +
    `S.browser_fallback_url=${encodeURIComponent(DOWNLOAD_URL)};end`
  const title = info?.name ? `Join "${info.name}" on Teza8` : 'Join a Circle on Teza8'
  const detail = info
    ? [
        info.amount != null ? `$${info.amount} share` : '',
        info.cadence ? info.cadence : '',
        info.members ? `${info.members} member${info.members === 1 ? '' : 's'}` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : ''
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="A savings Circle on Solana. Tap to open it in Teza8.">
<meta property="og:image" content="https://github.com/dayowin123/Teza8/raw/main/assets/images/icon.png">
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
background:#0B0C0E;color:#F4F5F7;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:24px}
.card{width:100%;max-width:380px;background:#15171B;border:1px solid #23262C;border-radius:20px;padding:28px;text-align:center}
img{width:64px;height:64px;border-radius:16px}h1{font-size:20px;margin:16px 0 4px}p{color:#9BA1AB;margin:0 0 20px;font-size:14px}
a.btn{display:block;padding:14px;border-radius:12px;font-weight:600;text-decoration:none;margin-top:10px}
.primary{background:#7C5CFF;color:#fff}.secondary{background:#1E2126;color:#F4F5F7;border:1px solid #2A2E35}
small{display:block;margin-top:18px;color:#6B717C;font-size:12px}
</style></head><body><div class="card">
<img src="https://github.com/dayowin123/Teza8/raw/main/assets/images/icon.png" alt="Teza8">
<h1>${esc(title)}</h1><p>${esc(detail || 'You were invited to a savings Circle.')}</p>
<a class="btn primary" id="open" href="${esc(intent)}">Open in Teza8</a>
<a class="btn secondary" href="${esc(DOWNLOAD_URL)}">Get Teza8 for Android</a>
<small>Price data by CoinGecko</small>
</div><script>
var ua=navigator.userAgent||'';if(/Android/i.test(ua)){location.href=${JSON.stringify(intent)}}
else{document.getElementById('open').href=${JSON.stringify(deep)}}
</script></body></html>`
  return new Response(html, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' },
  })
}
