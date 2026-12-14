# Teza8 CoinGecko proxy

Keeps the CoinGecko API key off the phone. The Teza8 app calls `https://<proxy>/api/v3/<endpoint>`; the proxy checks the endpoint and parameters against an allowlist, serves cached data when it can, and otherwise forwards to CoinGecko with the key from its environment.

| Env var             | Value                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| `COINGECKO_API_KEY` | your key (secret, never commit)                                                                           |
| `COINGECKO_PLAN`    | `demo` → `api.coingecko.com` + `x-cg-demo-api-key` · `pro` → `pro-api.coingecko.com` + `x-cg-pro-api-key` |
| `PORT`              | Node only, default 8787                                                                                   |

Allowlisted: `/ping`, `/simple/price`, `/simple/token_price/solana`, `/simple/supported_vs_currencies`, `/search`, `/search/trending`, `/coins/markets`, `/coins/{id}/market_chart`, `/onchain/simple/networks/solana/token_price/{mints}`, `/onchain/networks/solana/tokens/{mint}` (+ `/pools`, `/info`), `/onchain/networks/solana/trending_pools`. Everything else returns 403. Unknown query params return 400 (so nobody can inject a key param). Max 50 ids per call. Cache TTLs on the free Demo plan (10,000 calls a month): `/simple/price` 60 s (CoinGecko's own refresh rate on Demo), `/simple/token_price/solana` 180 s, `/coins/markets` 300 s, `/coins/{id}/market_chart` 300 s for 1 day, 30 min up to 7 days, 1 h up to 90 days, 6 h beyond, `/search` 1 h, `/search/trending` 15 min, onchain token price, token and pools 120 s, token info 1 h, trending pools 300 s (`COINGECKO_PLAN=pro` keeps the shorter paid-plan TTLs).

How the proxy saves CoinGecko calls:

- **Two cache layers:** this isolate's memory, then the Cloudflare Cache API (`caches.default`), which every isolate in a data centre shares. Without the shared layer each isolate paid for its own copy. Responses carry `x-teza8-cache` (`HIT`, `MISS`, `STALE`) and `x-teza8-age` (seconds).
- **Stale fallback:** every good answer is kept for 24 h. When CoinGecko refuses (429, quota, 401/403), errors (5xx) or is unreachable, the last good copy is served with `x-teza8-cache: STALE`, and CoinGecko is not asked again for that key for 30 s.
- **Keyless fallback:** when the keyed call is refused, it is retried once against the public keyless API (`https://api.coingecko.com/api/v3`, no key header); a refused key is skipped for 5 min (1 min for a plain per-minute 429). The prediction-round settlement price (`priceAt`) and the assistant's tools use the same path.
- **Quotes:** Circle payment quotes (valid 60 s) refuse a copy older than 90 s or marked STALE (the app reads `x-teza8-age`), so a quote is never priced from an old copy.
- **Same URL for the same coins:** `ids`, `vs_currencies` and `contract_addresses` are sorted and de-duplicated, and the app asks for one shared basket of coins, so Home, the strip, the wallet, quotes and the widget share one cache entry.

**Analyst (paid) key later:** set `COINGECKO_PLAN = "pro"` in `wrangler.toml` and update the `COINGECKO_API_KEY` secret; nothing changes in the app.

## AI routes (Cloudflare Workers AI)

- `POST /ai/chat` – the Teza8 assistant (`@cf/meta/llama-3.3-70b-instruct-fp8-fast` with tool calling). CoinGecko tools run here through the allowlist and cache above; payment actions are returned to the app, which always shows its confirm screen.
- `GET /ai/tts?text=…` or `POST /ai/tts {"text"}` – natural speech (`@cf/deepgram/aura-1`, MP3).

Limits: body ≤ 24 KB, ≤ 20 history turns, context ≤ 6 KB, speech ≤ 600 chars, 12 chats and 20 speech requests per minute per IP. Uses the free Workers AI allocation (10,000 neurons a day); when it runs out the app falls back to its offline parser. `/health` shows `"ai": true` when the binding is present. The local Node server (`server.mjs`) has no AI binding, so `/ai/*` answers 503 there.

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

Optional voice backup: when the free Workers AI day is used up, `/ai/tts` gets the same Aura voice from Deepgram
(free starting credit). Set a Deepgram API key; `/health` then shows `"voiceBackup": true`:

```bash
npx wrangler secret put DEEPGRAM_API_KEY
```

On Windows PowerShell use `npx.cmd wrangler deploy`. Check it: `https://<worker>/health` should show `"ai": true`.

Notes: without a key, `/simple/price` still works on the public API with low rate limits, but `/onchain/*` endpoints need a key.
