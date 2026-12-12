/**
 * App identity for Mobile Wallet Adapter. The app's MWA identity uri is this Worker's origin, so:
 *   GET /icon.png                      the Teza8 icon wallets show on their approval sheet
 *   GET /.well-known/assetlinks.json   Digital Asset Links: this origin vouches for the Android app
 *                                      com.dayowin.teza8 signed with the certificate(s) in the
 *                                      ANDROID_CERT_SHA256 secret (comma-separated SHA-256
 *                                      fingerprints, e.g. "AB:CD:...")
 * With both in place, wallets such as Phantom can verify Teza8 instead of warning that its
 * identity could not be verified.
 */
import { ICON_PNG_BASE64 } from './icon.mjs'

export const ANDROID_PACKAGE = 'com.dayowin.teza8'
const FP_RE = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/

/** Normalises fingerprints: upper case, colon separated; accepts plain 64-char hex too. Drops bad ones. */
export function parseFingerprints(raw) {
  return String(raw ?? '')
    .split(/[,\s]+/)
    .map((f) => f.trim().toUpperCase())
    .filter(Boolean)
    .map((f) => (/^[0-9A-F]{64}$/.test(f) ? f.match(/.{2}/g).join(':') : f))
    .filter((f) => FP_RE.test(f))
}

export function assetLinks(env) {
  const fps = parseFingerprints(env?.ANDROID_CERT_SHA256)
  if (!fps.length) return []
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
      target: { namespace: 'android_app', package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: fps },
    },
  ]
}

let iconBytes = null
function icon() {
  if (!iconBytes) {
    const bin = atob(ICON_PNG_BASE64)
    iconBytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) iconBytes[i] = bin.charCodeAt(i)
  }
  return iconBytes
}

/** Returns a Response for the identity routes, or null for any other path. */
export function handleIdentity(url, env) {
  if (url.pathname === '/.well-known/assetlinks.json') {
    return new Response(JSON.stringify(assetLinks(env)), {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'public, max-age=300',
        'access-control-allow-origin': '*',
      },
    })
  }
  if (url.pathname === '/icon.png' || url.pathname === '/favicon.png') {
    return new Response(icon(), {
      status: 200,
      headers: {
        'content-type': 'image/png',
        'cache-control': 'public, max-age=86400',
        'access-control-allow-origin': '*',
      },
    })
  }
  return null
}
