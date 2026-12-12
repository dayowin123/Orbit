# Orbit CoinGecko proxy

Keeps the CoinGecko API key off the phone. The Orbit app calls `https://<proxy>/api/v3/<endpoint>`; the proxy checks the endpoint and parameters against an allowlist, serves cached data when it can, and otherwise forwards to CoinGecko with the key from its environment.

| Env var             | Value                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| `COINGECKO_API_KEY` | your key (secret, never commit)                                                                           |
| `COINGECKO_PLAN`    | `demo` → `api.coingecko.com` + `x-cg-demo-api-key` · `pro` → `pro-api.coingecko.com` + `x-cg-pro-api-key` |
| `PORT`              | Node only, default 8787                                                                                   |

Allowlisted: `/ping`, `/simple/price`, `/simple/token_price/solana`, `/simple/supported_vs_currencies`, `/search`, `/search/trending`, `/coins/markets`, `/coins/{id}/market_chart`, `/onchain/simple/networks/solana/token_price/{mints}`, `/onchain/networks/solana/tokens/{mint}` (+ `/pools`, `/info`), `/onchain/networks/solana/trending_pools`. Everything else returns 403. Unknown query params return 400 (so nobody can inject a key param). Max 50 ids per call. Cache TTLs: `/simple/price` 20 s (Circle payment quotes expire after 60 s, so a quote is never priced from an old cache entry), `/coins/markets` 120 s, `/coins/{id}/market_chart` 300 s, `/search` 600 s, `/search/trending` 300 s, onchain token and pools 60 s, token info 300 s, trending pools 120 s.

**Analyst (paid) key later:** set `COINGECKO_PLAN = "pro"` in `wrangler.toml` and update the `COINGECKO_API_KEY` secret; nothing changes in the app.

## AI routes (Cloudflare Workers AI)

- `POST /ai/chat` – the Orbit assistant (`@cf/meta/llama-3.3-70b-instruct-fp8-fast` with tool calling). CoinGecko tools run here through the allowlist and cache above; payment actions are returned to the app, which always shows its confirm screen.
- `GET /ai/tts?text=…` or `POST /ai/tts {"text"}` – natural speech (`@cf/deepgram/aura-1`, MP3).

Limits: body ≤ 24 KB, ≤ 20 history turns, context ≤ 6 KB, speech ≤ 600 chars, 12 chats and 20 speech requests per minute per IP. Uses the free Workers AI allocation (10,000 neurons a day); when it runs out the app falls back to its offline parser. `/health` shows `"ai": true` when the binding is present. The Node server (`server.mjs`, Render) has no AI binding, so `/ai/*` answers 503 there.

## Run locally

```bash
cp .env.example .env   # add your key; Node reads env vars, e.g. with: node --env-file=.env src/server.mjs
npm test
npm start
curl "http://localhost:8787/api/v3/simple/price?ids=seeker&vs_currencies=usd"
```

## Deploy free

**Cloudflare Workers**

```bash
npx wrangler login
npx wrangler deploy                        # wrangler.toml binds Workers AI ([ai] binding = "AI"); nothing extra to set
npx wrangler secret put COINGECKO_API_KEY  # first deploy only; the secret survives redeploys
```

App identity for Mobile Wallet Adapter (`/icon.png` and `/.well-known/assetlinks.json`): set the SHA-256 of the
APK signing certificate (from `eas credentials -p android`), several separated by commas:

```bash
npx wrangler secret put ANDROID_CERT_SHA256
```

On Windows PowerShell use `npx.cmd wrangler deploy`. Check it: `https://<worker>/health` should show `"ai": true`.

**Render** – the repo root has `render.yaml` (free web service, `rootDir: proxy`). In Render: New → Blueprint → select the repo → set `COINGECKO_API_KEY`. Free instances sleep when idle; the first request after a nap takes ~30 s.

Notes: without a key, `/simple/price` still works on the public API with low rate limits, but `/onchain/*` endpoints need a key.
