# Orbit CoinGecko proxy

Keeps the CoinGecko API key off the phone. The Orbit app calls `https://<proxy>/api/v3/<endpoint>`; the proxy checks the endpoint and parameters against an allowlist, serves cached data when it can, and otherwise forwards to CoinGecko with the key from its environment.

| Env var             | Value                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| `COINGECKO_API_KEY` | your key (secret, never commit)                                                                           |
| `COINGECKO_PLAN`    | `demo` → `api.coingecko.com` + `x-cg-demo-api-key` · `pro` → `pro-api.coingecko.com` + `x-cg-pro-api-key` |
| `PORT`              | Node only, default 8787                                                                                   |

Allowlisted: `/ping`, `/simple/price`, `/simple/token_price/solana`, `/simple/supported_vs_currencies`, `/search`, `/coins/markets`, `/coins/{id}/market_chart`, `/onchain/simple/networks/solana/token_price/{mints}`, `/onchain/networks/solana/tokens/{mint}`. Everything else returns 403. Unknown query params return 400 (so nobody can inject a key param). Max 50 ids per call. Cache TTLs: `/simple/price` 20 s (Circle payment quotes expire after 60 s, so a quote is never priced from an old cache entry), `/coins/markets` 120 s, `/coins/{id}/market_chart` 300 s, `/search` 600 s.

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
npx wrangler deploy
npx wrangler secret put COINGECKO_API_KEY
```

**Render** – the repo root has `render.yaml` (free web service, `rootDir: proxy`). In Render: New → Blueprint → select the repo → set `COINGECKO_API_KEY`. Free instances sleep when idle; the first request after a nap takes ~30 s.

Notes: without a key, `/simple/price` still works on the public API with low rate limits, but `/onchain/*` endpoints need a key.
