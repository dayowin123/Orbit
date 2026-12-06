# Orbit

**Save together in dollars, pay in the crypto you hold, priced live by CoinGecko.**
Orbit is a native Android app for the Solana Seeker. Friends and family form **Circles**: everyone puts in the same **dollar share** each week (say, $20) and members take turns collecting the whole pot. Each member pays their share in **USDC, USDT, SOL, BTC (cbBTC) or ETH (whETH) on Solana**. At pay time Orbit fetches the live CoinGecko price, works out the exact token amount, and records the payment's dollar value on chain, so the pot is always tracked in US dollars. Orbit also has a voice assistant, a Prices watch view and a home-screen widget showing your Circle pot in USD.

Built for the **CoinGecko x Superteam "Long Tail" hackathon, Seeker Mobile Apps track**.

> **APK download:** _GitHub release link goes here once built_ → `https://github.com/dayowin123/orbit/releases/latest`
> **Demo video:** _link goes here_

---

## Features

|                         |                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Dollar Circles**      | A Circle is set in US dollars ("$20 a week"). Members collect in turn. No server, no smart contract: a Circle is defined by its invite (QR code or `orbit://join` link).                                                                                                                                                                                                                                     |
| **Pay in any token**    | Pick USDC, USDT, SOL, cbBTC or whETH. Orbit quotes the live CoinGecko price ("1 SOL = $187.42 · Price data by CoinGecko"), converts your dollar share to an exact amount rounded up to the token's decimals, refreshes the quote every 60 s, and sends it with Mobile Wallet Adapter plus a verifiable memo.                                                                                                 |
| **Pot value card**      | The pot in USD: credited at the dollar value each member paid, what it is worth now at live prices, and each member's contribution by token. Every payment's quoted price is cross-checked against CoinGecko's price history (✓ or ⚠).                                                                                                                                                                       |
| **Prices**              | Live USD prices and 7-day sparklines for BTC, ETH, LTC, SOL, SKR, USDC and USDT. Litecoin and native BTC/ETH are watch-only (see [docs/TOKENS.md](./docs/TOKENS.md)).                                                                                                                                                                                                                                        |
| **Discover**            | Trending on CoinGecko, Solana ecosystem top gainers and losers, trending Solana pools, search for any coin, and your price alerts. Every coin opens a coin page with a 7d/30d chart, 24h high/low, market cap and **Set alert**.                                                                                                                                                                             |
| **Price alerts**        | On **any** CoinGecko coin or **any** Solana token address: goes above / drops below a price, or moves X% in 24h. Checked by the background task and every time Orbit opens; a local notification opens the coin or token page. Tokens Orbit can pay with get a **Pay a Circle with this** button (no fake swaps).                                                                                            |
| **Scan before you buy** | Scan or paste a Solana token address: CoinGecko onchain price, FDV, market cap, liquidity, top pools with age, volume and buys/sells, mint/freeze authority, GT Score and holders, summed up in plain words with a simple risk level.                                                                                                                                                                        |
| **Wallet**              | SOL and every SPL / Token-2022 holding valued in USD, with the wallet's **24h change** computed from CoinGecko 24h price changes (also on Home and the widget), each with a 7-day CoinGecko sparkline. Long-tail tokens CoinGecko does not list are priced from GeckoTerminal onchain data.                                                                                                                  |
| **Reminders**           | Local notifications (no Firebase): your share is due tomorrow, you collect today, a member paid ("Sam paid $20.00 in SOL"). A background task checks the chain about every 30 minutes.                                                                                                                                                                                                                       |
| **Voice assistant**     | A real AI assistant (Llama 3.3 70B on Cloudflare Workers AI) with CoinGecko tools: price, 24h high/low, market cap and weekly performance of **any** coin, what's trending, your wallet value and your Circles. It remembers the conversation on your phone (Clear chat anytime) and answers in a natural voice (Deepgram Aura). Payments it starts always open the confirm screen before your wallet signs. |
| **Home-screen widget**  | Wallet value, current Circle pot in USD (contributed / target · live value), SKR price with 24h change, your next Circle payment or payout, and a ◆ Seeker Genesis badge.                                                                                                                                                                                                                                    |

Tabs: **Home · Discover · Circles · Wallet · Voice · Settings**, plus **Prices**, **Coin** pages and **Token check** pages.

---

## How it works

### Circles without a server

A Circle is a small JSON object encoded as base64url in the invite:

```
orbit://join?v=2&d=<base64url({ id, name, amountUsd, cadence, startDate, members[], network })>
```

- `members` is the ordered list of wallet addresses. Member 1 collects in round 1, member 2 in round 2, and so on.
- Round _r_ is due on `startDate + (r − 1) × cadence`. The collector receives a pot worth `amountUsd × (members − 1)`.
- Older v1 invites (a USDC amount) still open and become the same dollar share.

### Paying a share in any token

1. On the confirm screen the member picks a token allowed on the Circle's network (`lib/tokens.ts`: devnet = USDC + SOL, mainnet = USDC, USDT, SOL, cbBTC, whETH).
2. Orbit calls CoinGecko `/simple/price` (USD, `include_last_updated_at`, `precision=full`) through the proxy and builds a **quote** (`lib/quote.ts`): `amount = share ÷ price`, rounded **up** to the token's decimals with bigint maths, plus a 0.5% buffer on volatile tokens. The quote shows a 60-second countdown and is refetched when it expires; a CoinGecko price older than 5 minutes is flagged.
3. The transaction is a native SOL `SystemProgram.transfer` to the collector's wallet, or an SPL `transferChecked` into the collector's associated token account (created in the same transaction if missing), plus this memo, signed with **Mobile Wallet Adapter**:

```
orbit:v2 c=<circleId> r=<round> m=<member> usd=20.00 tok=SOL px=187.4213 ts=1765030000
```

4. To show who paid, Orbit calls `getSignaturesForAddress` on each round's collector wallet (every Orbit payment touches it), keeps signatures whose memo names the Circle, fetches them with `getParsedTransactions` and checks: the signer is the memo's member and owes that round, the token and mint match the registry for that network, the destination is the collector, `usd ≥ share`, `amount × px ≥ usd` (same rounding as the quote) and the quote landed within 10 minutes. The ledger records each payment's **USD value at payment time**, so the pot is tracked in dollars even when members pay in SOL or BTC.

### Project layout

```
app/                 expo-router screens: (tabs)/index, circles, wallet, voice, settings; circle/new, circle/[id], join, confirm, scan, prices
lib/                 pure, unit-tested logic (no React Native imports)
  tokens.ts          token registry: payable tokens per network (verified mints, CoinGecko ids, decimals) + watch-only assets
  quote.ts           dollar share → exact token amount, quote expiry, staleness
  memo.ts            build/parse the v2 contribution memo
  chain/payments.ts  verify multi-token Circle payments from parsed transactions
  circle/            round math, invite encode/decode, reminders, USD pot ledger + price cross-check
  sparkline.ts       CoinGecko price series → SVG sparkline points
  intents.ts         rule-based voice intent parser
  pricing.ts         USD price helpers and formatting
  genesis.ts         Seeker Genesis Token check
services/            RPC, CoinGecko client (via proxy), storage, notifications, background task, MWA payments, assistant
widget/              Android home-screen widget (react-native-android-widget)
proxy/               CoinGecko proxy: Cloudflare Worker + Node server, with tests
docs/TOKENS.md       how every mint, CoinGecko id and decimals value was verified; the Litecoin decision
__tests__/           jest tests
```

---

## Setup

Requirements: Node 20+ and a free [Expo account](https://expo.dev/signup). Windows beginners: follow **[BUILD_APK_WINDOWS.md](./BUILD_APK_WINDOWS.md)** step by step.

```bash
npm install
cp .env.example .env          # only EXPO_PUBLIC_ORBIT_PROXY_URL, no keys
npm run check                 # typecheck + lint + jest + proxy tests
```

### `.env.example`

```
EXPO_PUBLIC_ORBIT_PROXY_URL=https://orbit-coingecko-proxy.bromo981.workers.dev
```

There is **no CoinGecko key in the app or the repo**. The key lives only in the proxy's environment. The proxy URL can also be changed at runtime in **Settings → Price proxy**.

### Run the proxy (free)

```bash
cd proxy
cp .env.example .env    # put your free CoinGecko Demo key here (never commit it)
npm test                # node --test
npm start               # http://localhost:8787/health
```

Deploy for free, either way:

- **Cloudflare Workers:** `cd proxy && npx wrangler deploy`, then `npx wrangler secret put COINGECKO_API_KEY`. `wrangler.toml` already binds Workers AI (`[ai] binding = "AI"`) for the assistant and its voice; nothing else to set.
- **Render (free plan):** New → Blueprint → pick this repo. `render.yaml` creates `orbit-proxy`; set `COINGECKO_API_KEY` in the dashboard.

`COINGECKO_PLAN=demo` uses `https://api.coingecko.com/api/v3` with header `x-cg-demo-api-key`. `COINGECKO_PLAN=pro` uses `https://pro-api.coingecko.com/api/v3` with header `x-cg-pro-api-key`.

### Build the APK (free, in the cloud)

```bash
npx eas-cli login
npx eas-cli build -p android --profile preview
```

`eas.json` has a `preview` profile with `android.buildType: "apk"`. EAS Build's free tier builds the APK on Expo's servers and gives you a download link.

---

## How the CoinGecko API is used

CoinGecko prices are the core of Orbit: a Circle is set in dollars, and every contribution is converted, recorded and valued with CoinGecko data. All calls go **app → Orbit proxy → CoinGecko**. The proxy only forwards an allowlist of endpoints and query parameters, caches responses to stay inside free limits (`/simple/price` only 20 s, because payment quotes expire after 60 s), and adds the key server-side. **No API key is in the app or the repo.**

| Endpoint (via the Orbit proxy)                                                                                   | Used for                                                                                                                                                                                                           | Screen                                                          | Proxy cache |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- | ----------- |
| `GET /simple/price?ids=…&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true&precision=full` | **Pay-time quotes** (dollar share → exact USDC/USDT/SOL/cbBTC/whETH amount), the pot's live value, payable-token prices, SKR price, wallet 24h change, **price alerts on any coin** (one call for all coin alerts) | Confirm, Circle, Home, Wallet, Voice, Widget, background alerts | 20 s        |
| `GET /coins/markets?vs_currency=usd&ids=…&sparkline=true&price_change_percentage=24h`                            | Prices watch view with 7-day sparklines                                                                                                                                                                            | Prices                                                          | 120 s       |
| `GET /coins/markets?vs_currency=usd&ids={id}&price_change_percentage=24h,7d`                                     | **Coin page** for any coin: price, 24h high/low, market cap, rank, volume, 7d change; AI tool `coin_price`                                                                                                         | Coin page, Voice                                                | 120 s       |
| `GET /coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=100`                | **Solana ecosystem movers** (top gainers / losers in 24h)                                                                                                                                                          | Discover                                                        | 120 s       |
| `GET /coins/{id}/market_chart?vs_currency=usd&days=7` / `days=30`                                                | Coin page 7d/30d chart, Wallet sparklines, AI tool `price_history` ("how did SOL do this week?")                                                                                                                   | Coin page, Wallet, Voice                                        | 300 s       |
| `GET /coins/{id}/market_chart?vs_currency=usd&days=30`                                                           | **Cross-check** each contribution's quoted price against CoinGecko's history (✓ / ⚠)                                                                                                                               | Circle pot card                                                 | 300 s       |
| `GET /search?query=…`                                                                                            | Find any coin by name or symbol; AI tool `coin_search` and coin resolution                                                                                                                                         | Discover, Voice                                                 | 600 s       |
| `GET /search/trending`                                                                                           | **Trending on CoinGecko**; AI tool `trending_coins`                                                                                                                                                                | Discover, Voice                                                 | 300 s       |
| `GET /simple/token_price/solana?contract_addresses=…&vs_currencies=usd&include_24hr_change=true`                 | Price (and 24h change) of any other SPL token in the wallet by mint                                                                                                                                                | Wallet, Home, Widget                                            | 60 s        |
| `GET /onchain/simple/networks/solana/token_price/{mints}?include_24hr_price_change=true`                         | GeckoTerminal price + 24h change for long-tail tokens; **price alerts on any Solana token** (one call for all token alerts)                                                                                        | Wallet, background alerts                                       | 60 s        |
| `GET /onchain/networks/solana/tokens/{address}`                                                                  | **Scan before you buy**: price, FDV, market cap, liquidity, 24h volume                                                                                                                                             | Token check                                                     | 60 s        |
| `GET /onchain/networks/solana/tokens/{address}/pools`                                                            | Scan before you buy: top pools, DEX, pool age, liquidity, 24h volume, buys/sells                                                                                                                                   | Token check                                                     | 60 s        |
| `GET /onchain/networks/solana/tokens/{address}/info`                                                             | Scan before you buy: mint/freeze authority, GT Score, holders and top-10 share (holders is Beta; hidden when missing), honeypot flag                                                                               | Token check                                                     | 300 s       |
| `GET /onchain/networks/solana/trending_pools`                                                                    | **Trending Solana pools** (tap one to check its token)                                                                                                                                                             | Discover                                                        | 120 s       |
| `GET /ping`                                                                                                      | Proxy health test                                                                                                                                                                                                  | Settings                                                        | 30 s        |
| `GET /coins/{id}` (build time, not in the app)                                                                   | `detail_platforms.solana` verified every mint and decimals before hard-coding ([docs/TOKENS.md](./docs/TOKENS.md))                                                                                                 | `lib/tokens.ts`                                                 | –           |

**Staying inside the Demo plan (30 calls/min, 10,000/month):** every response is cached in the Worker (TTLs above) and the app's React Query stale times match them; alerts batch every coin into one `/simple/price` call and every token into one onchain price call; Discover loads three lists once and refreshes only on pull. To move to a paid **Analyst** key later, set `COINGECKO_PLAN = "pro"` in `proxy/wrangler.toml` and put the new key in the `COINGECKO_API_KEY` secret: the proxy then calls `pro-api.coingecko.com` with `x-cg-pro-api-key`; the app does not change.

The AI assistant's CoinGecko tools run **inside the proxy**, through the same allowlist and cache as the app's own calls, so a chat turn costs at most a few cached CoinGecko requests and stays inside the Demo plan limits. Any reply that quotes a price shows **"Price data by CoinGecko"** under the chat bubble.

**Everything is in US dollars.** Circle shares, pot values, wallet value and prices all use CoinGecko's `usd` field.

**Attribution:** every screen and the widget that shows CoinGecko data displays **"Price data by CoinGecko"** linking to `https://www.coingecko.com?utm_source=orbit&utm_medium=referral`; the confirm screen shows it right next to the quote ("1 SOL = $187.42 · Price data by CoinGecko"); onchain prices also credit GeckoTerminal.

## How AI is used

All AI runs on **Cloudflare Workers AI** through the same free Worker as the CoinGecko proxy (`[ai] binding = "AI"` in `proxy/wrangler.toml`, free daily allocation of 10,000 neurons). The app holds no AI key.

| Route              | Model                                      | What it does                                                                                                                                                                                                                                                                                                                                              |
| ------------------ | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /ai/chat`    | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | The app sends the last 20 chat turns (stored on the phone with AsyncStorage, so Orbit remembers across sessions) and a compact snapshot: wallet connected, short address, network, balances and USD value, Circles with next payout and due dates, live prices of the payable tokens, contact names. The model answers in plain words and can call tools. |
| `GET/POST /ai/tts` | `@cf/deepgram/aura-1`                      | Turns the reply into natural speech (MP3) that the app streams with `expo-audio`. Toggle **Spoken replies** in Settings. If speech fails the reply stays text (no robotic fallback voice).                                                                                                                                                                |

**Tools the model can call:** `coin_price`, `coin_search`, `trending_coins`, `price_history` (CoinGecko, executed in the Worker) and two app actions, `pay_circle` and `send_token`. App actions are returned to the phone, validated, turned into the same intents the offline parser produces, and always open the **confirm screen**; the wallet signs only after you approve. The model can never sign or send anything.

**Limits:** request body ≤ 24 KB, history ≤ 20 turns × 1,200 characters, context ≤ 6 KB, speech ≤ 600 characters, per-IP rate limits (12 chats and 20 speech requests a minute). If the AI is unreachable (offline, quota used up, timeout) the app falls back to its on-device rule-based parser and marks the answer "Offline mode".

## How Solana Mobile is used

- **Mobile Wallet Adapter** (`@wallet-ui/react-native-web3js`, from the official `npx solana-mobile create` Expo template): connect, and sign-and-send for every Circle contribution (native SOL transfer or SPL `transferChecked` + `orbit:v2` memo) and voice payment. Works with Seed Vault on Seeker and with the free **Fake Wallet** for testing.
- **Multi-token payments on Solana**: the token registry gates tokens per network (devnet: SOL + USDC; mainnet: USDC, USDT, SOL, cbBTC, whETH). All SPL mints are classic SPL Token accounts verified on mainnet RPC.
- **Seeker Genesis Token**: on mainnet Orbit reads the wallet's Token-2022 accounts and marks a mint as an SGT only when its `TokenGroupMember.group` **and** `MetadataPointer.metadataAddress` both equal `GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te` and the balance is non-zero. The badge is cosmetic; Orbit gates nothing on it (Solana Mobile recommends server-side checks for anything that grants rewards).
- **SKR**: mint `SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3`, CoinGecko id `seeker`, shown on Home, Prices and the widget.
- **Native Android**: Expo / React Native (no webview), home-screen widget with the Circle pot in USD, local notifications, background task, camera QR scanning, on-device speech recognition, natural text-to-speech from Workers AI, SVG sparklines.

### Supported tokens

| Pay with | CoinGecko id           | Devnet                                             | Mainnet                                            |
| -------- | ---------------------- | -------------------------------------------------- | -------------------------------------------------- |
| USDC     | `usd-coin`             | `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` (6) | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (6) |
| SOL      | `solana`               | native (9)                                         | native (9)                                         |
| USDT     | `tether`               | –                                                  | `Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB` (6) |
| cbBTC    | `coinbase-wrapped-btc` | –                                                  | `cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij` (8)  |
| whETH    | `ethereum-wormhole`    | –                                                  | `7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs` (8) |

**Litecoin is not a payment option.** CoinGecko lists no Solana contract for `litecoin`, and the only Litecoin-named Solana tokens are unrelated memecoins, so LTC (like native BTC and ETH) appears in the **Prices** view only. Details and sources: [docs/TOKENS.md](./docs/TOKENS.md).

---

## Test it on devnet (all free)

1. Install a wallet: on Seeker use the built-in wallet; on any Android phone or emulator install **Fake Wallet** (from the [Mobile Wallet Adapter repo](https://github.com/solana-mobile/mobile-wallet-adapter), `android/fakewallet`).
2. Install the Orbit APK, open **Settings** and make sure **Network = Devnet** (default). Using **Phantom**? Its network must match: Settings → Developer Settings → **Testnet Mode** on → **Solana Devnet** ([Phantom docs](https://docs.phantom.com/developer-powertools/testnet-mode)); otherwise Phantom opens and shows nothing. Orbit times out after 60 s with this hint.
3. **Wallet → Connect wallet**. Copy your address.
4. Get free devnet SOL at **https://faucet.solana.com** (pays fees, and you can pay a share in SOL).
5. Optional: get free devnet USDC at **https://faucet.circle.com** (choose _Solana Devnet_). Orbit's devnet USDC mint is `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`.
6. **Circles → New Circle**: name it, share e.g. `$1`, first round = today, add a second wallet (a second Fake Wallet account or a friend's address). Create.
7. On the second phone (or after switching accounts) scan the QR from the Circle screen, tap **Add Circle**, then **Pay your $1.00 share**. Pick **SOL**: the screen shows "1 SOL = $… · Price data by CoinGecko", the exact SOL amount, a 60 s countdown and the memo. Approve in the wallet.
8. Back on the first phone, pull to refresh: the member shows ✓ "$1.00 in SOL", and the **Pot value** card shows the pot in USD, what it is worth now, the SOL line and "✓ matches CoinGecko". Add the **Orbit widget**: it shows the pot in USD.
9. Voice tab: try _"pay my circle in USDC"_, _"what's trending on CoinGecko?"_ and _"how did bonk do this week?"_. Open **Prices** from Home to see BTC, ETH and LTC with 7-day sparklines.

On **mainnet** (Settings → Network) the token chips add USDT, cbBTC and whETH.

---

## Tests

```bash
npm test              # jest (123 tests): token registry, quotes (rounding, expiry), v2 memos, multi-token payment verification,
                      #   USD pot ledger + price cross-check, sparklines, round math, invites, intents, pricing, genesis, reminders,
                      #   AI action parsing + context snapshot, wallet error messages and timeouts,
                      #   price alerts, onchain token parsing + risk summary, wallet 24h change
npm run proxy:test    # node --test (28 tests): allowlist incl. the pay-flow calls, demo/pro upstream, caching/TTL, errors, no key leakage,
                      #   /ai/chat with a mocked Workers AI binding (CoinGecko tools, app actions, limits, rate limit), /ai/tts
npm run typecheck
npm run lint:check
```

## Screenshots

See [`docs/screenshots/`](./docs/screenshots/) (to be added from a real device).

## Hackathon note

Orbit was built from scratch during the hackathon window, starting **1 December 2026**, on top of the official Solana Mobile Expo template (`npx solana-mobile@latest create`).

## License

Apache-2.0 (inherited from the Solana Mobile template).
