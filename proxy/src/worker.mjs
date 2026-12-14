// Cloudflare Worker entry. Set the key with: npx wrangler secret put COINGECKO_API_KEY
// Prediction rounds escrow (optional): npx wrangler secret put PRED_ESCROW_SECRET
import { handle } from './core.mjs'
import { settleDue } from './predict.mjs'
export { CircleHub } from './circles.mjs'

export default {
  async fetch(request, env, ctx) {
    // Cache API writes finish after the response is sent.
    return handle(request, env, { waitUntil: (p) => ctx.waitUntil(p) })
  },
  // Every minute: pay the winners of finished prediction rounds (no-op when the escrow is not set).
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(settleDue(env).catch(() => []))
  },
}
