// Cloudflare Worker entry. Set the key with: npx wrangler secret put COINGECKO_API_KEY
import { handle } from './core.mjs'

export default {
  async fetch(request, env) {
    return handle(request, env)
  },
}
