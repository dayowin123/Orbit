<p align="center"><img src="./assets/images/icon.png" width="112" alt="Teza8 icon"></p>

# Teza8

### Save together. Track the market.

Teza8 is a native Android app for the Solana Seeker that brings group savings and live market data into one place. Friends and family form a Circle, everyone puts in the same dollar share each round, and one member takes the whole pot in turn. Each member can pay their share in USDC, USDT, SOL, cbBTC (Coinbase wrapped BTC) or whETH (Wormhole wrapped ETH): Teza8 prices the payment at the live CoinGecko rate, and who has paid is read straight from Solana. Around that sit live CoinGecko prices and charts, short price prediction rounds for friends, and an AI assistant that knows both the market and your Circles. Teza8 runs on Solana mainnet.

Built for the CoinGecko x Superteam "Long Tail" hackathon, Seeker Mobile Apps track.

## Links

- Demo video: https://www.youtube.com/watch?v=okrigkNnxe8
- Download APK: https://github.com/dayowin123/Teza8/releases/latest

## Features

**Circles (rotating savings)**

- A Circle is set in US dollars, for example $20 every week. Everyone pays the same share each round, and one member takes the pot, in a fixed order.
- Pay your share in USDC, USDT, SOL, cbBTC or whETH. At pay time Teza8 fetches the live CoinGecko price, works out the exact token amount, and shows "1 SOL = $… · Price data by CoinGecko" with a 60 second quote.
- Paid status is read from Solana. Each payment carries a short memo, and the app checks the transactions on chain to show who has paid and the pot's value in dollars.
- Invite people with a QR code, a link, or by adding their wallet address. Members get alerts when their share is due, when they collect, and when someone pays.

**Predict**

- Inside a Circle, start a round and guess where SOL or BTC will be when the timer ends. Rounds run from 5 minutes up to 24 hours, and guesses close halfway through.
- Stakes are in SOL (USDC also works). The closest guess wins the pot, ties split it.
- Rounds settle at the CoinGecko price, and the payout is sent on chain from the round's escrow wallet. A round nobody else joins returns the stake.

**Ask**

- An AI assistant you can type or talk to. It looks up live CoinGecko data (prices, weekly moves, top gainers, trending coins) and knows your Circles and wallet balances.
- Replies can be spoken aloud. Any payment it starts opens the normal confirm screen first; it can never sign on its own.

**Wallet and the rest**

- Teza8 Wallet plus Phantom through Mobile Wallet Adapter. Teza8 Wallet is created on the phone (12 recovery words, stored in the Android Keystore, unlocked with fingerprint or PIN); Circle payments and prediction stakes go through Phantom.
- Send and Receive, with QR scanning.
- Discover: search any coin or paste a token address, trending coins, trending memecoins, Solana ecosystem movers, and a token check with onchain liquidity and pool data.
- Convert between any coin and any currency CoinGecko quotes.
- Home screen widget with SKR, SOL, BTC, ETH and JUP prices and your Circle's progress.
- Smart nudges: at most two local notifications a day, built from real market moves and your own Circles, never during quiet hours.

## How it uses CoinGecko

CoinGecko is the price source for everything in Teza8. All calls go from the app to a small Cloudflare Worker proxy, which forwards only an allowlist of endpoints and parameters, adds the API key on the server, and caches each answer. No API key is in the app or in this repo.

| Endpoint                                              | Used for                                                                                                                                  | Proxy cache (Demo plan) |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `/simple/price`                                       | Payment quotes for Circle shares, live prices on Home, the converter, the live last point of every chart, price alerts, wallet 24h change | 60 s                    |
| `/simple/supported_vs_currencies`                     | Currency list in the converter                                                                                                            | 1 day                   |
| `/simple/token_price/solana`                          | USD price of other SPL tokens in the wallet, by mint                                                                                      | 180 s                   |
| `/coins/markets`                                      | Markets strip with 7-day lines, coin pages, widget coins, Solana ecosystem movers, trending memecoins, top gainers in Ask                 | 300 s                   |
| `/coins/{id}/market_chart`                            | Coin page charts (1D, 7D, 1M, 1Y), wallet sparklines, cross-check of each payment's quoted price, weekly moves in Ask                     | 300 s to 6 h, by range  |
| `/coins/{id}/market_chart/range`                      | Price at the end of a prediction round (used by the Worker when it settles)                                                               | none                    |
| `/search`                                             | Coin search in Discover and Ask                                                                                                           | 1 h                     |
| `/search/trending`                                    | Trending coins in Discover and Ask                                                                                                        | 15 min                  |
| `/onchain/simple/networks/solana/token_price/{mints}` | GeckoTerminal prices for long-tail Solana tokens, token price alerts                                                                      | 120 s                   |
| `/onchain/networks/solana/tokens/{address}`           | Token check: price, FDV, market cap, liquidity, volume                                                                                    | 120 s                   |
| `/onchain/networks/solana/tokens/{address}/pools`     | Token check: top pools, age, volume, buys and sells                                                                                       | 120 s                   |
| `/onchain/networks/solana/tokens/{address}/info`      | Token check: mint and freeze authority, GT Score, holders                                                                                 | 1 h                     |
| `/ping`                                               | Proxy health check in Settings                                                                                                            | 30 s                    |

Caching keeps the app inside the free Demo plan. The Worker keeps each answer in memory and in Cloudflare's edge cache, collapses identical requests, and serves the last good answer for up to a day if CoinGecko is unreachable. The app batches requests (one `/simple/price` call for all payable tokens, one call for all price alerts, one `/coins/markets` call for the whole markets strip). On a paid plan, set `COINGECKO_PLAN = "pro"` in `proxy/wrangler.toml` and the proxy switches to `pro-api.coingecko.com` with shorter cache times; the app does not change.

Attribution: every screen that shows CoinGecko data, the Ask replies that quote a price, and the widget show "Price data by CoinGecko", linking to coingecko.com. Onchain prices also credit GeckoTerminal.

## How it uses Solana Mobile

- **Mobile Wallet Adapter.** Connecting, paying a Circle share, staking in a prediction round and topping up the Teza8 Wallet all go through MWA (`@wallet-ui/react-native-web3js`, from the official Solana Mobile Expo template) on `solana:mainnet`. Works with Phantom, Solflare and Seed Vault on Seeker. The saved auth token is reused, so most payments open the wallet straight to the approval.
- **Seeker and SKR.** SKR is on Home, Discover, Prices and the widget. Teza8 reads the wallet's Token-2022 accounts to show a Seeker Genesis Token badge (cosmetic only; nothing is gated on it).
- **Android APK.** A native Expo / React Native app (no webview) with a home screen widget, local notifications, a background task, camera QR scanning and on-device speech recognition. Package `com.dayowin.teza8`.
- **Digital Asset Links.** The Worker serves `/.well-known/assetlinks.json` for `com.dayowin.teza8` and its signing certificate, plus the app icon, so wallets can verify the app's identity instead of showing an "unverified app" warning.

## Screenshots

| Home                                                                  | Circle                                                                    | Predict                                                                       | Ask                                                                    |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| <img src="./docs/screenshots/home.jpg" width="200" alt="Home screen"> | <img src="./docs/screenshots/circle.jpg" width="200" alt="Circle screen"> | <img src="./docs/screenshots/predict.jpg" width="200" alt="Prediction round"> | <img src="./docs/screenshots/ask.jpg" width="200" alt="Ask assistant"> |

## Try it

1. Install Phantom on an Android phone (or use the wallet on Seeker). In Phantom, Testnet Mode must be off, since Teza8 is a mainnet app.
2. Download the APK from the [latest release](https://github.com/dayowin123/Teza8/releases/latest) and install it.
3. Without a wallet you can already browse Home, Discover, coin charts and Convert.
4. Tap Connect and approve in Phantom. Your balances show in USD.
5. To try a Circle, create one with a small share (for example $0.10), add a second wallet, and pay the share in SOL or USDC. Keep about 0.01 SOL for network fees. Paying moves real tokens, so use tiny amounts.
6. In the Circle's Predict tab, start a 5 minute round with a small SOL stake.
7. In Ask, try "top gainers today", "how is SOL doing this week?" or "what's my wallet worth?".

## Build from source

Requirements: Node 20+ and a free [Expo account](https://expo.dev/signup). On Windows, see [BUILD_APK_WINDOWS.md](./BUILD_APK_WINDOWS.md).

```bash
npm install
cp .env.example .env    # only the proxy URL, no keys
npm run check           # typecheck, lint, app tests, proxy tests
```

Build the APK in one of two ways:

- EAS: `npx eas-cli build -p android --profile preview` (the `preview` profile in `eas.json` builds an APK).
- GitHub Actions: the `Build APK` workflow (`.github/workflows/build-apk.yml`) builds the same preview APK on GitHub's runners. Run it from the Actions tab; it needs one repo secret, `EXPO_TOKEN`, and attaches the APK to the run.

The app reads Solana from free public RPCs (`api.mainnet-beta.solana.com`, with PublicNode as fallback). A private RPC can be set with `EXPO_PUBLIC_SOLANA_RPC_URL` at build time.

## Run the proxy

The proxy is a Cloudflare Worker in `proxy/` (details in [proxy/README.md](./proxy/README.md)). It also hosts the AI assistant (Workers AI), the Circle membership hub (a Durable Object) and the prediction round settlement (a cron every minute).

```bash
cd proxy
npm test
npx wrangler deploy
npx wrangler secret put COINGECKO_API_KEY      # your CoinGecko API key
npx wrangler secret put PRED_ESCROW_SECRET     # escrow key for prediction rounds
npx wrangler secret put ANDROID_CERT_SHA256    # app signing cert fingerprint(s) for assetlinks.json
npx wrangler secret put DEEPGRAM_API_KEY       # optional: backup voice for spoken replies
```

The deployed Worker is named `orbit-coingecko-proxy` (an earlier project name, kept so existing invites and links keep working). Point the app at your own Worker by setting `EXPO_PUBLIC_TEZA8_PROXY_URL` in `.env`, or at runtime in Settings. Never commit secret values; `wrangler secret put` stores them in Cloudflare only.

## Tech stack

- Expo / React Native, TypeScript, expo-router, React Query
- Solana web3.js and SPL Token, Mobile Wallet Adapter (`@wallet-ui/react-native-web3js`)
- `react-native-android-widget` for the home screen widget, `react-native-svg` for charts and avatars, Reanimated for live charts
- expo-secure-store and expo-local-authentication for the Teza8 Wallet
- Cloudflare Workers (proxy, cache, cron), Durable Objects (Circle hub), Workers AI (Llama 3.3 70B for Ask, Deepgram Aura for speech)
- CoinGecko API, including GeckoTerminal onchain endpoints

## Tests

```bash
npm test              # app logic (Jest): quotes, memos, payment checks, Circle rounds and ledger, predictions, converter, widget, nudges and more
npm run proxy:test    # proxy (node --test): allowlist, caching, AI routes, Circle hub, prediction settlement
npm run typecheck
npm run lint:check
```

`npm run check` runs all of them.

## License

Apache-2.0 (inherited from the Solana Mobile template). See [LICENSE](./LICENSE).
