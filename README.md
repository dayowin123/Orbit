<p align="center"><img src="./assets/images/icon.png" width="112" alt="Teza8 icon"></p>

# Teza8

### Save together. Track the market.

**Save together in dollars, pay in the crypto you hold, priced live by CoinGecko.**
Teza8 is a native Android app for the Solana Seeker. Friends and family form **Circles**: everyone puts in the same **dollar share** each week (say, $20) and members take turns collecting the whole pot. Each member pays their share in **USDC, USDT, SOL, BTC (cbBTC) or ETH (whETH) on Solana**. At pay time Teza8 fetches the live CoinGecko price, works out the exact token amount, and records the payment's dollar value on chain, so the pot is always tracked in US dollars. Teza8 also has live CoinGecko charts, a coin/currency converter, an AI assistant you can type or talk to, and a home-screen widget showing your Circle pot in USD. Teza8 runs on **Solana mainnet**.

Built for the **CoinGecko x Superteam "Long Tail" hackathon, Seeker Mobile Apps track**.

> **APK download:** _GitHub release link goes here once built_ → `https://github.com/dayowin123/Teza8/releases/latest`
> **Demo video:** _link goes here_

---

## Features

|                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Dollar Circles**      | A Circle is set in US dollars ("$20 a week"). Members collect in turn. Start alone and share the QR: people who scan it tap **Join** (one wallet signature, no fee) and appear for the host and every member. A wallet the host adds finds the Circle on its own phone with a notification. Membership is shared through a tiny Circle hub on the Teza8 Worker (a Durable Object; public names and addresses only); payments stay on chain.                                                                                                                            |
| **Pay in any token**    | Pick USDC, USDT, SOL, cbBTC or whETH. Teza8 quotes the live CoinGecko price ("1 SOL = $187.42 · Price data by CoinGecko"), converts your dollar share to an exact amount rounded up to the token's decimals, refreshes the quote every 60 s, and sends it with Mobile Wallet Adapter plus a verifiable memo.                                                                                                                                                                                                                                                           |
| **Payout card**         | The round's payout in USD: credited at the dollar value each member paid, what it is worth now at live prices, and each member's contribution by token. Every payment's quoted price is cross-checked against CoinGecko's price history.                                                                                                                                                                                                                                                                                                                               |
| **Prices**              | Live USD prices and 7-day sparklines for BTC, ETH, LTC, SOL, SKR, USDC and USDT. Litecoin and native BTC/ETH are watch-only (see [docs/TOKENS.md](./docs/TOKENS.md)).                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Live charts**         | A markets strip on Home and Discover (BTC, SOL, ETH, SKR, BONK, JUP: 7-day line + 24h change; prices tick every **10 s** on a paid CoinGecko plan, every 60 s on the free Demo plan). Every coin page has a live chart with **1D / 7D / 1M / 1Y**, touch-to-scrub (price + time under your finger), the 1D chart refreshing every 60 s and ending on the live `/simple/price` value.                                                                                                                                                                                   |
| **Converter**           | Convert any amount between any CoinGecko coin and any coin or currency CoinGecko quotes (USD by default; EUR, GBP, JPY, BTC, gold and the rest of `/simple/supported_vs_currencies`), e.g. 1 USDC → SOL, with swap, live rate and last-updated time. Opens from Home, Discover and every coin page.                                                                                                                                                                                                                                                                    |
| **Discover**            | Search any coin or paste a token address, the markets strip, trending on CoinGecko, **trending memecoins**, Solana ecosystem gainers and losers, and your price alerts. Every coin opens a coin page with the live chart, 24h high/low, market cap and **Set alert**.                                                                                                                                                                                                                                                                                                  |
| **Price alerts**        | On **any** CoinGecko coin or **any** Solana token address: goes above / drops below a price, or moves X% in 24h. Checked by the background task and every time Teza8 opens; a local notification opens the coin or token page. Tokens Teza8 can pay with get a **Pay a Circle with this** button (no fake swaps).                                                                                                                                                                                                                                                      |
| **Scan before you buy** | Scan or paste a Solana token address: CoinGecko onchain price, FDV, market cap, liquidity, top pools with age, volume and buys/sells, mint/freeze authority, GT Score and holders, summed up in plain words with a simple risk level.                                                                                                                                                                                                                                                                                                                                  |
| **Wallet**              | SOL and every SPL / Token-2022 holding valued in USD, with the wallet's **24h change** computed from CoinGecko 24h price changes (also on Home and the widget), each with a 7-day CoinGecko sparkline. Long-tail tokens CoinGecko does not list are priced from GeckoTerminal onchain data.                                                                                                                                                                                                                                                                            |
| **Reminders**           | Local notifications (no Firebase): your share is due tomorrow, you collect today, a member paid ("Sam paid $20.00 in SOL"). A background task checks the chain about every 30 minutes.                                                                                                                                                                                                                                                                                                                                                                                 |
| **Ask (AI assistant)**  | Type or tap the mic. A real AI assistant (Llama 3.3 70B on Cloudflare Workers AI) with CoinGecko tools: price, 24h high/low, market cap and weekly performance of **any** coin, what's trending, and everything in the app: your name, wallet balances, every Circle (members by name, who has paid this round, what you have put in), prediction rounds, alerts and settings. It remembers the conversation on your phone (Clear anytime) and answers in a natural voice (Deepgram Aura). Payments it starts always open the confirm screen before your wallet signs. |
| **Home-screen widget**  | Resizable from 2x1. Small shows one coin at a time, rotating **SKR, SOL, BTC, ETH** on each update (dots show which); medium lists SKR, SOL and BTC with 24h change and SKR's 7-day mini chart when it fits; large lists SKR, SOL, BTC, ETH and JUP plus your wallet balance and your Circle's progress this round (each tile can be switched off in Settings > Home screen). All coins come from one CoinGecko `/coins/markets` call. Seeker Genesis badge. Drawn natively with SVG and the bundled Inter font.                                                       |

| **Live "Up or Down" charts** | Each running prediction round shows a Phantom-style live card: the coin, the price with rolling digits, a line that runs forward in time with a glowing pulsing end dot (green above the round's start price, red below), a dashed target line at the start price, an mm:ss countdown to the end and the Up / Down split of the stakes (guesses above vs below the start). **Settings > Home > Live charts** (off by default) gives the Home BTC, SOL, ETH and SKR cards the same ticking price and glowing tail. Animation runs on the phone (Reanimated, UI thread). Live prices come from the free, keyless Coinbase Exchange ticker (Kraken as fallback), polled every 2.5 s only while a live card is on screen and the app is open, kept in a 120-tick in-memory buffer; the start price is the Coinbase 1-minute candle at the round's creation. **CoinGecko calls do not change**, and rounds still settle at the CoinGecko price. |

| **Prediction rounds** | Inside a Circle, friends stake USDC on where **SOL or BTC** will be when a timer ends (15 min to 24 h). Guesses close halfway. The **closest guess wins the whole prize**, paid automatically by the Teza8 escrow at the CoinGecko price (ties split). Every stake is a memo'd USDC transfer to the escrow, so the chain is the ledger; a cron on the Teza8 Worker settles finished rounds. Players' stakes carry a tiny SOL tip that pays the payout fee. |

| **Profile** | A one-time "What should we call you?" (skippable) drives the Home greeting ("Good evening, bromo981", by the phone's local time). Pick one of **30 original avatars** made by Teza8 (pixel critters and planets drawn with `react-native-svg` from a seeded generator, nothing downloaded); until you pick, your avatar is derived from your wallet address. Shown on Home, Profile, Settings and next to you in Circle member lists. |

Tabs: **Home · Discover · Circles · Wallet · Ask · Settings**, plus **Convert**, **Profile**, **Prices**, **Coin** pages and **Token check** pages. The UI uses the bundled **Inter** font (SIL OFL) everywhere, so phones with a decorative system font still render it cleanly, one line-icon set, and tabular figures for prices.

> **Formerly Orbit.** The app was renamed Teza8 (package `com.dayowin.teza8`, scheme `teza8://`). It still opens legacy `orbit://` links, and the on-chain memo prefixes (`orbit:v2`, `orbit:p1`), the Worker (`orbit-coingecko-proxy`) and its signed join text keep their original names so existing Circles, rounds and invites keep working.

---

## How it works

### Circles without a server

A Circle is a small JSON object encoded as base64url in the invite:

```
teza8://join?v=2&d=<base64url({ id, name, amountUsd, cadence, startDate, members[], network: "mainnet" })>
```

- `members` is the ordered list of wallet addresses. Member 1 collects in round 1, member 2 in round 2, and so on.
- Round _r_ is due on `startDate + (r − 1) × cadence`. The collector receives a pot worth `amountUsd × (members − 1)`.
- Older v1 invites (a USDC amount) still open and become the same dollar share. Invites and Circles saved by earlier test builds with `devnet` open as mainnet Circles.

### Paying a share in any token

1. On the confirm screen the member picks a payable token (`lib/tokens.ts`: USDC, USDT, SOL, cbBTC, whETH on Solana mainnet).
2. Teza8 calls CoinGecko `/simple/price` (USD, `include_last_updated_at`, `precision=full`) through the proxy and builds a **quote** (`lib/quote.ts`): `amount = share ÷ price`, rounded **up** to the token's decimals with bigint maths, plus a 0.5% buffer on volatile tokens. The quote shows a 60-second countdown and is refetched when it expires; a CoinGecko price older than 5 minutes is flagged.
3. The transaction is a native SOL `SystemProgram.transfer` to the collector's wallet, or an SPL `transferChecked` into the collector's associated token account (created in the same transaction if missing), plus this memo, signed with **Mobile Wallet Adapter**:

```
orbit:v2 c=<circleId> r=<round> m=<member> usd=20.00 tok=SOL px=187.4213 ts=1765030000
```

4. To show who paid, Teza8 calls `getSignaturesForAddress` on each round's collector wallet (every Teza8 payment touches it), keeps signatures whose memo names the Circle, fetches them with `getParsedTransactions` and checks: the signer is the memo's member and owes that round, the token and mint match the registry, the destination is the collector, `usd ≥ share`, `amount × px ≥ usd` (same rounding as the quote) and the quote landed within 10 minutes. The ledger records each payment's **USD value at payment time**, so the pot is tracked in dollars even when members pay in SOL or BTC.

### Prediction rounds: one pot per Circle

- A Circle has **one open round at a time**. While a round takes entries, the Circle shows **Join** with a countdown to the cutoff and hides Start. Before a stake for a new round, the app asks the Worker (`GET /pred/round?c=<circleId>`), which answers 409 with the open round if there is one.
- The Worker also reads it that way on chain: a `new` memo for a Circle whose open round has the same asset and coin (landing before that round's cutoff) counts as a **join of the open round**, so everyone plays for one pot. Settlements written by this Worker carry `m=1`; a settlement without it came from an older Worker that paid each round on its own, and reading one un-merges those rounds, so history reads exactly as it was paid.
- Lengths: **5 min**, 15 min, 1 h, 2 h, 4 h, 24 h. Guesses close halfway (2.5 min for a 5 min round). Closest guess takes the pot, ties split. A round nobody else joins returns the stake, and the app says so while it waits.
- New rounds reach the rest of the Circle as a local notification ("New prediction in Family: BTC in 5 min. Join before 2:35 PM") that opens the round, plus a banner on Home and the Circle. The phone checks `GET /pred/open?c=<id,id,...>` on open, on return to the front, every 3 minutes, on the Circles tab and in the background task.
- A settled round shows a result card: the winner, their guess, the final CoinGecko price, the payout and the explorer link, or why the stake came back.

### Deleting a Circle sticks

Deleting a Circle opens no wallet and signs nothing. The app records it on the Circle hub (`POST /circles/hide`, a tombstone per wallet + Circle); the hub accepts it only from a member of a Circle it knows, at most 20 an hour per wallet, since a tombstone only hides that Circle from that wallet's own restore. `/circles/mine` leaves it out and returns the list as `hidden`, so clearing the app's data or reinstalling does not bring it back. Joining again from an invite clears it.

A Circle pays weekly, every 2 weeks, or every 1 to 365 days (Custom). Custom periods are stored as `d` plus the days (`d3`, `d30`); 7 and 14 days are stored as `weekly` and `biweekly`.

### Project layout

```
app/                 expo-router screens: (tabs)/index, discover, circles, wallet, voice (Ask), settings; circle/new, circle/[id], join, confirm, scan, prices, convert, profile, coin/[id], token/[address]
lib/                 pure, unit-tested logic (no React Native imports)
  tokens.ts          token registry: payable mainnet tokens (verified mints, CoinGecko ids, decimals) + watch-only assets
  chart.ts           chart geometry, ranges, scrub lookup, live last point
  convert.ts         coin/currency converter maths from one /simple/price call
  avatars.ts         the 30 generated avatars (seeded, deterministic)
  greeting.ts        time-of-day greeting
  settings.ts        settings shape + migrations (drops the old network setting)
  rpc.ts             mainnet RPC fetch with fallback on 429/403/5xx
  wallet-errors.ts   Mobile Wallet Adapter errors → plain messages; when to clear a stale authorization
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
# optional: your own mainnet RPC (defaults below are free and keyless)
# EXPO_PUBLIC_SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
# EXPO_PUBLIC_SOLANA_RPC_FALLBACK_URL=https://solana-rpc.publicnode.com
```

**Solana RPC.** Teza8 reads balances, blockhashes and payment history from `https://api.mainnet-beta.solana.com` and switches to PublicNode (`https://solana-rpc.publicnode.com`) on a rate limit (429), a block (403), a server error or a network failure, with a short backoff (`lib/rpc.ts`). Both are free and need no key. Transactions are broadcast by the wallet itself (`signAndSendTransactions`), and Teza8 confirms them by polling `getSignatureStatuses` (no websocket). For heavier use set `EXPO_PUBLIC_SOLANA_RPC_URL` to a private RPC at build time.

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

CoinGecko prices are the core of Teza8: a Circle is set in dollars, and every contribution is converted, recorded and valued with CoinGecko data. All calls go **app → Teza8 proxy → CoinGecko**. The proxy only forwards an allowlist of endpoints and query parameters, caches responses to stay inside free limits (`/simple/price` only 20 s, because payment quotes expire after 60 s), and adds the key server-side. **No API key is in the app or the repo.**

| Endpoint (via the Teza8 proxy)                                                                                      | Used for                                                                                                                                                                                                                                                                 | Screen                                                        | Proxy cache |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- | ----------- |
| `GET /simple/price?ids=…&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true&precision=full`    | **Live last point of every coin chart** (every 30 s); **pay-time quotes** (dollar share → exact USDC/USDT/SOL/cbBTC/whETH amount), the pot's live value, payable-token prices, SKR price, wallet 24h change, **price alerts on any coin** (one call for all coin alerts) | Confirm, Circle, Home, Wallet, Ask, Coin page, Widget, alerts | 20 s        |
| `GET /simple/price?ids={a},{b}&vs_currencies=usd,{eur…}&include_last_updated_at=true&precision=full`                | **Converter**: both sides of a pair in one call (coin ↔ coin, coin ↔ currency, currency ↔ currency via a bitcoin bridge), refreshed every 60 s                                                                                                                           | Convert                                                       | 20 s        |
| `GET /simple/supported_vs_currencies`                                                                               | Converter currency list (USD default, then EUR, GBP, JPY, … BTC, ETH, XAU)                                                                                                                                                                                               | Convert                                                       | 1 day       |
| `GET /coins/markets?vs_currency=usd&ids=bitcoin,solana,ethereum,seeker,bonk,jupiter-exchange-solana&sparkline=true` | **Markets strip** with 7-day lines and 24h change (one call for six coins, every 60 s)                                                                                                                                                                                   | Home, Discover                                                | 120 s       |
| `GET /coins/markets?vs_currency=usd&ids=…&sparkline=true&price_change_percentage=24h`                               | Prices watch view with 7-day sparklines; the **widget**'s coins (SKR, SOL, BTC, ETH, JUP) and payable tokens in one call                                                                                                                                                 | Prices, Widget                                                | 120 s       |
| `GET /coins/markets?vs_currency=usd&ids={id}&price_change_percentage=24h,7d`                                        | **Coin page** for any coin: price, 24h high/low, market cap, rank, volume, 7d change; AI tool `coin_price`                                                                                                                                                               | Coin page, Voice                                              | 120 s       |
| `GET /coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=100`                   | **Solana ecosystem movers** (top gainers / losers in 24h)                                                                                                                                                                                                                | Discover                                                      | 120 s       |
| `GET /coins/{id}/market_chart?vs_currency=usd&days=1` / `7` / `30` / `365`                                          | **Coin page live chart** 1D/7D/1M/1Y with touch scrub (1D refetched every 60 s, 7D every 5 min), Wallet sparklines, AI tool `price_history`                                                                                                                              | Coin page, Wallet, Voice                                      | 300 s       |
| `GET /coins/{id}/market_chart?vs_currency=usd&days=30`                                                              | **Cross-check** each contribution's quoted price against CoinGecko's history                                                                                                                                                                                             | Circle pot card                                               | 300 s       |
| `GET /search?query=…`                                                                                               | Find any coin by name or symbol; AI tool `coin_search` and coin resolution                                                                                                                                                                                               | Discover, Voice                                               | 600 s       |
| `GET /search/trending`                                                                                              | **Trending on CoinGecko**; AI tool `trending_coins`                                                                                                                                                                                                                      | Discover, Voice                                               | 300 s       |
| `GET /simple/token_price/solana?contract_addresses=…&vs_currencies=usd&include_24hr_change=true`                    | Price (and 24h change) of any other SPL token in the wallet by mint                                                                                                                                                                                                      | Wallet, Home, Widget                                          | 60 s        |
| `GET /onchain/simple/networks/solana/token_price/{mints}?include_24hr_price_change=true`                            | GeckoTerminal price + 24h change for long-tail tokens; **price alerts on any Solana token** (one call for all token alerts)                                                                                                                                              | Wallet, background alerts                                     | 60 s        |
| `GET /onchain/networks/solana/tokens/{address}`                                                                     | **Scan before you buy**: price, FDV, market cap, liquidity, 24h volume                                                                                                                                                                                                   | Token check                                                   | 60 s        |
| `GET /onchain/networks/solana/tokens/{address}/pools`                                                               | Scan before you buy: top pools, DEX, pool age, liquidity, 24h volume, buys/sells                                                                                                                                                                                         | Token check                                                   | 60 s        |
| `GET /onchain/networks/solana/tokens/{address}/info`                                                                | Scan before you buy: mint/freeze authority, GT Score, holders and top-10 share (holders is Beta; hidden when missing), honeypot flag                                                                                                                                     | Token check                                                   | 300 s       |
| `GET /coins/markets?vs_currency=usd&category=meme-token&order=volume_desc&per_page=20`                              | **Trending memecoins** (memecoins with the most 24h volume)                                                                                                                                                                                                              | Discover                                                      | 120 s       |
| `GET /coins/{id}/market_chart/range` and `/simple/price` (Worker cron)                                              | **Prediction rounds**: the SOL or BTC price at the round's end, which decides the winner                                                                                                                                                                                 | Circle                                                        | –           |
| `GET /ping`                                                                                                         | Proxy health test                                                                                                                                                                                                                                                        | Settings                                                      | 30 s        |
| `GET /coins/{id}` (build time, not in the app)                                                                      | `detail_platforms.solana` verified every mint and decimals before hard-coding ([docs/TOKENS.md](./docs/TOKENS.md))                                                                                                                                                       | `lib/tokens.ts`                                               | –           |

**Staying inside the Demo plan (30 calls/min, 10,000/month):** every response is cached in the Worker (TTLs above) and the app's React Query stale times match them; alerts batch every coin into one `/simple/price` call and every token into one onchain price call; Discover loads three lists once and refreshes only on pull; the markets strip is one shared call for Home and Discover; the coin chart's 1D refresh (60 s) is served from the Worker cache, and the live last point comes from the 20 s `/simple/price` cache. The markets strip's live prices tick every 10 s only when the proxy runs a paid plan; on Demo they stay at 60 s. To move to a paid **Analyst** key later, set `COINGECKO_PLAN = "pro"` in `proxy/wrangler.toml` and put the new key in the `COINGECKO_API_KEY` secret: the proxy then calls `pro-api.coingecko.com` with `x-cg-pro-api-key`; the app does not change.

The AI assistant's CoinGecko tools run **inside the proxy**, through the same allowlist and cache as the app's own calls, so a chat turn costs at most a few cached CoinGecko requests and stays inside the Demo plan limits. Any reply that quotes a price shows **"Price data by CoinGecko"** under the chat bubble.

**US dollars by default.** Circle shares, pot values, wallet value and prices use CoinGecko's `usd` field; the converter can show any currency CoinGecko supports.

**Attribution:** every screen and the widget that shows CoinGecko data displays **"Price data by CoinGecko"** linking to `https://www.coingecko.com?utm_source=teza8&utm_medium=referral`; the confirm screen shows it right next to the quote ("1 SOL = $187.42 · Price data by CoinGecko"); onchain prices also credit GeckoTerminal.

## How AI is used

All AI runs on **Cloudflare Workers AI** through the same free Worker as the CoinGecko proxy (`[ai] binding = "AI"` in `proxy/wrangler.toml`, free daily allocation of 10,000 neurons). The app holds no AI key.

| Route              | Model                                      | What it does                                                                                                                                                                                                                                                                                                                                              |
| ------------------ | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /ai/chat`    | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | The app sends the last 20 chat turns (stored on the phone with AsyncStorage, so Teza8 remembers across sessions) and a compact snapshot: wallet connected, short address, network, balances and USD value, Circles with next payout and due dates, live prices of the payable tokens, contact names. The model answers in plain words and can call tools. |
| `GET/POST /ai/tts` | `@cf/deepgram/aura-1`                      | Turns the reply into natural speech (MP3) that the app streams with `expo-audio`. Toggle **Spoken replies** in Settings. If speech fails the reply stays text (no robotic fallback voice).                                                                                                                                                                |

**Tools the model can call:** `coin_price`, `coin_search`, `trending_coins`, `price_history` (CoinGecko, executed in the Worker) and two app actions, `pay_circle` and `send_token`. App actions are returned to the phone, validated, turned into the same intents the offline parser produces, and always open the **confirm screen**; the wallet signs only after you approve. The model can never sign or send anything.

**Limits:** request body ≤ 24 KB, history ≤ 20 turns × 1,200 characters, context ≤ 6 KB, speech ≤ 600 characters, per-IP rate limits (12 chats and 20 speech requests a minute). If the AI is unreachable (offline, quota used up, timeout) the app falls back to its on-device rule-based parser and marks the answer "Offline mode".

## How Solana Mobile is used

- **Mobile Wallet Adapter** (`@wallet-ui/react-native-web3js`, from the official `npx solana-mobile create` Expo template) on chain `solana:mainnet`, identity `{ name: 'Teza8', uri: 'https://orbit-coingecko-proxy.bromo981.workers.dev', icon: 'icon.png' }`. The Teza8 Worker serves the icon and `/.well-known/assetlinks.json` (Digital Asset Links for `com.dayowin.teza8` and its signing certificate), so wallets can verify the app instead of warning that its identity could not be verified. Every payment and signature runs in one session that **reauthorizes with the saved auth token** (no Connect sheet when the wallet accepts it); only if the wallet rejects the token does Teza8 authorize once and save the new one. Sign-and-send uses `minContextSlot`. If you come back from the wallet without answering, Teza8 notices (AppState) and shows a clear error with Retry. Works with Phantom, Solflare, Seed Vault on Seeker and the **Fake Wallet**.
- **Teza8 Wallet (hybrid with Phantom)**: on the first run after Phantom connects, Teza8 creates a wallet on the phone (BIP39 12 words, Solana key on `m/44'/501'/0'/0'`, so the same words open it in Phantom). The words and key live only in the Android Keystore (`expo-secure-store`); sending, showing the words and moving funds out need the fingerprint or phone PIN (`expo-local-authentication`). Home shows **Teza8 Wallet** and **Phantom** balances; **Top up** moves SOL or USDC from Phantom with one approval; Send goes from the Teza8 Wallet with no app switch (or from Phantom); Receive shows either address. Circle payments and prediction stakes always go through Phantom (MWA).
- **Multi-token payments on Solana mainnet**: USDC, USDT, SOL, cbBTC, whETH. All SPL mints are classic SPL Token accounts verified on mainnet RPC.
- **Seeker Genesis Token**: on mainnet Teza8 reads the wallet's Token-2022 accounts and marks a mint as an SGT only when its `TokenGroupMember.group` **and** `MetadataPointer.metadataAddress` both equal `GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te` and the balance is non-zero. The badge is cosmetic; Teza8 gates nothing on it (Solana Mobile recommends server-side checks for anything that grants rewards).
- **SKR**: mint `SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3`, CoinGecko id `seeker`, shown on Home, Prices and the widget.
- **Native Android**: Expo / React Native (no webview), home-screen widget with the Circle pot in USD, local notifications, background task, camera QR scanning, on-device speech recognition, natural text-to-speech from Workers AI, SVG sparklines.

### Supported tokens

| Pay with | CoinGecko id           | Mainnet mint (decimals)                            |
| -------- | ---------------------- | -------------------------------------------------- |
| USDC     | `usd-coin`             | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (6) |
| USDT     | `tether`               | `Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB` (6) |
| SOL      | `solana`               | native (9)                                         |
| cbBTC    | `coinbase-wrapped-btc` | `cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij` (8)  |
| whETH    | `ethereum-wormhole`    | `7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs` (8) |

**Litecoin is not a payment option.** CoinGecko lists no Solana contract for `litecoin`, and the only Litecoin-named Solana tokens are unrelated memecoins, so LTC (like native BTC and ETH) appears in the **Prices** view only. Details and sources: [docs/TOKENS.md](./docs/TOKENS.md).

---

## Test it (Solana mainnet)

Teza8 runs on **Solana mainnet only**. Most of the app needs no funds at all; paying a Circle moves real tokens, so use tiny amounts.

1. Install a wallet: on Seeker use the built-in wallet; on any Android phone install **Phantom** or **Solflare**, or the free **Fake Wallet** (from the [Mobile Wallet Adapter repo](https://github.com/solana-mobile/mobile-wallet-adapter), `android/fakewallet`). In Phantom, **Testnet Mode must be off** (Settings → Developer Settings), otherwise it opens and shows nothing for a mainnet app.
2. Install the Teza8 APK. On first launch Teza8 asks **What should we call you?** (or Skip). Home greets you by the time of day; tap the avatar (top right) to pick one of 30 avatars.
3. **No wallet needed:** Home and Discover show the live markets strip; open any coin for the 1D/7D/1M/1Y chart and drag across it to scrub; open **Convert** (Home, Discover or a coin page) and try 1 USDC → SOL, then SOL → EUR, then swap.
4. **Connect (read-only, free):** Wallet → **Connect wallet** and approve in the wallet. Teza8 shows your balances in USD with 24h change and Seeker Genesis status. With Fake Wallet this works on mainnet with an empty account. If anything goes wrong you get a clear error with **Retry**; **Settings → Reset wallet connection** clears a stuck saved connection.
5. **Pay a Circle (needs a little SOL):** keep ~0.01 SOL for network fees. **Circles → New Circle**: name it, share e.g. `$0.10`, first round = today, add a second wallet you control or a friend's. On the second phone (or account) scan the QR, tap **Add Circle**, then **Pay your $0.10 share** and pick **SOL** or **USDC**: the screen shows "1 SOL = $… · Price data by CoinGecko", the exact amount, a 60 s countdown and the memo. Approve in the wallet; Teza8 confirms on chain and links to Solana Explorer.
6. Back on the first phone, pull to refresh: the member shows as paid with "$0.10 in SOL", and the **Pot value** card shows the pot in USD and that the price matches CoinGecko. Add the **Teza8 widget** to see the pot in USD.
7. **Ask** tab: type or tap the mic and try _"what's trending on CoinGecko?"_, _"how did bonk do this week?"_ or _"pay my circle in USDC"_.

---

## Tests

```bash
npm test              # jest (145 tests): mainnet-only token registry + settings/Circle migration, RPC fallback, quotes (rounding, expiry),
                      #   v2 memos, multi-token payment verification, converter maths, chart geometry + scrub, greeting, 30 avatars,
                      #   USD pot ledger + price cross-check, sparklines, round math, invites, intents, pricing, genesis, reminders,
                      #   AI action parsing + context snapshot, wallet error messages, timeouts and when to clear a stale authorization,
                      #   price alerts, onchain token parsing + risk summary, wallet 24h change
npm run proxy:test    # node --test (28 tests): allowlist incl. the pay-flow calls, demo/pro upstream, caching/TTL, errors, no key leakage,
                      #   /ai/chat with a mocked Workers AI binding (CoinGecko tools, app actions, limits, rate limit), /ai/tts
npm run typecheck
npm run lint:check
```

## Screenshots

See [`docs/screenshots/`](./docs/screenshots/) (to be added from a real device).

## Hackathon note

Teza8 was built from scratch during the hackathon window, starting **1 December 2026**, on top of the official Solana Mobile Expo template (`npx solana-mobile@latest create`).

## License

Apache-2.0 (inherited from the Solana Mobile template).
