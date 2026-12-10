# Superteam submission: Teza8

**Track:** CoinGecko x Superteam "Long Tail" – Seeker Mobile Apps
**Deadline:** 15 Dec 2026, 23:59 UTC
**Repo:** https://github.com/dayowin123/Orbit _(push before submitting)_
**APK:** https://github.com/dayowin123/Orbit/releases/latest _(attach the EAS APK to a release)_
**Demo video (≤3 min):** _YouTube / Loom link_

---

## Short description (one line)

Teza8 turns your Seeker into a dollar savings club: members pay their share in USDC, USDT, SOL, BTC or ETH on Solana, converted at the live CoinGecko price, with the pot tracked in US dollars.

## Submission text

**What it is.** Teza8 is a native Android app for the Solana Seeker that brings rotating savings groups on chain. Friends form a **Circle** set in US dollars ("$20 a week") and take turns collecting the pot. Each member pays their share in the crypto they actually hold: **USDC, USDT, SOL, cbBTC or whETH**. Teza8 also has a **voice assistant** ("Pay my circle in SOL", "Price of litecoin"), a **Prices** watch view and an **Android home-screen widget** showing the Circle pot in USD, wallet value, the SKR price and a Seeker Genesis badge.

**Why.** Rotating savings groups are how millions of people save, but they run on trust, notebooks and chat threads, and they force everyone into one currency. Teza8 keeps the simple habit, sets the goal in dollars, and lets each member pay with whatever token they have. Every contribution is a verifiable Solana transfer whose dollar value is fixed at payment time.

**How it uses CoinGecko (the core of the product).**

- **Pay-time quotes:** `/simple/price` (USD, `include_last_updated_at`, `precision=full`) prices the chosen token; Teza8 converts the dollar share into an exact token amount rounded up to the token's decimals (bigint maths, 0.5% buffer on volatile tokens), shows "1 SOL = $X · Price data by CoinGecko", expires the quote after 60 s and refetches, and flags prices CoinGecko last updated more than 5 minutes ago.
- **On-chain dollar ledger:** the memo records circle, round, member, USD value, token, CoinGecko price used and quote time; the pot is tracked in dollars.
- **Pot value card:** contributed USD vs live value now (`/simple/price`), broken down by token and by member.
- **Price integrity:** each contribution's quoted price is cross-checked against CoinGecko history (`/coins/{id}/market_chart`) and flagged when it is more than 5% off.
- **Wallet sparklines** (`market_chart`, 7 days), **Prices view** for BTC, ETH, LTC, SOL, SKR and stablecoins (`/coins/markets` with sparklines), `/simple/token_price/solana` and GeckoTerminal onchain prices for long-tail tokens, `/search` for spoken token names.
- Every mint, CoinGecko id and decimals value was verified against CoinGecko `/coins/{id}` (`detail_platforms.solana`) and mainnet RPC before being hard-coded.
- All calls go through an open-source proxy (Cloudflare Worker or Render free tier) that allowlists endpoints, caches responses and keeps the API key off the device. Attribution is on every price screen and the widget.

**How it uses Solana Mobile.** Mobile Wallet Adapter for connect and sign-and-send of native SOL and SPL `transferChecked` payments with memos (Seed Vault on Seeker, Fake Wallet for testing); Solana mainnet only, paying in USDC, USDT, SOL, cbBTC or whETH; clear connect errors with Retry and a Reset wallet connection in Settings; Seeker Genesis Token detection via Token-2022 group-member and metadata-pointer extensions; SKR price on Home and the widget; native widget, local notifications, background chain checks, QR scanning, speech recognition and text-to-speech. No webview.

**Honest scope.** Litecoin has no Solana token on CoinGecko (only unrelated memecoins use the name), so LTC is shown as a price only, as are native BTC and ETH; members pay with cbBTC / whETH on Solana instead.

**Serverless by design.** A Circle is defined by its invite (QR / `teza8://join` deep link). Teza8 reads and verifies payments straight from the chain with free public RPC, so there is no backend holding funds or data.

**Quality.** 100 jest tests (token registry with pinned verified mints, quote rounding and expiry, memo encoding, multi-token on-chain payment validation incl. replay/underpayment/wrong-mint cases, USD pot ledger, price cross-check, sparklines, rounds, invites, voice intents, Genesis, reminders) and 14 proxy tests with `node --test`; TypeScript strict and ESLint clean.

**Built during the hackathon** (from 1 Dec 2026) on the official Solana Mobile Expo template.

## Tech

Expo SDK 58 · React Native 0.88 · expo-router · @wallet-ui/react-native-web3js (MWA) · @solana/web3.js · @solana/spl-token · react-native-svg · expo-notifications · expo-background-task · expo-speech-recognition · expo-speech · expo-camera · expo-contacts · react-native-android-widget · CoinGecko API (Demo) · Cloudflare Workers / Render

---

## Demo video script (≤ 3:00)

Record the phone screen (Seeker or Android with Phantom / Fake Wallet, **mainnet**). Prepare beforehand: two wallets with a little SOL for fees (and a little USDC for one), one Circle already created with 3 members starting today, the widget on the home screen.

| Time      | Show                                                                                                                           | Say                                                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:15 | Home screen with the Teza8 widget                                                                                              | "This is Teza8, a savings club on your Seeker. The widget shows our Circle pot in dollars, my wallet value and the SKR price, all from CoinGecko."             |
| 0:15–0:35 | Open app → Home: "Pay-with prices" card                                                                                        | "Circles are set in dollars, like $20 a week. Each of us pays in whatever we hold: USDC, SOL, and on mainnet USDT, Bitcoin and Ether on Solana."               |
| 0:35–1:00 | Circles → New Circle: name, $1 share, weekly, add member by QR / contact, reorder                                              | "There is no server: the Circle lives in this invite." Show the QR.                                                                                            |
| 1:00–1:40 | Second phone: Pay your share → pick **SOL** → "1 SOL = $X · Price data by CoinGecko", exact amount, 60 s countdown, memo → MWA | "Teza8 pulls the live CoinGecko price, converts my dollar share to the exact SOL amount and writes the price into the memo. The quote refreshes every minute." |
| 1:40–2:10 | First phone: Pot value card: $ contributed, worth now, by token, by member, "matches CoinGecko"                                | "The pot is tracked in dollars at the moment each person paid, and Teza8 checks each price against CoinGecko's history."                                       |
| 2:10–2:30 | Prices view: BTC, ETH, LTC sparklines; Wallet sparklines                                                                       | "Litecoin has no Solana token, so it is watch-only. Bitcoin and Ether are paid as cbBTC and whETH."                                                            |
| 2:30–2:50 | Voice: "Pay my circle in USDC" → confirm screen; "Price of litecoin"                                                           | "I can also just ask. Payments always stop at a confirm screen."                                                                                               |
| 2:50–3:00 | Logo + repo URL                                                                                                                | "Teza8. Save together in dollars, pay in any token, priced by CoinGecko."                                                                                      |

## Checklist before submitting

- [ ] Deploy the proxy (Render or Cloudflare) with your CoinGecko Demo key; set its URL in `eas.json` or in app Settings
- [ ] Build the APK (`BUILD_APK_WINDOWS.md`), test on mainnet with tiny amounts (Phantom or Fake Wallet)
- [ ] Push the repo to GitHub (`dayowin123/Orbit`), create a release, attach the APK
- [ ] Add screenshots to `docs/screenshots/` and the README
- [ ] Record and upload the demo video, paste links above and in the README
- [ ] Submit on Superteam Earn before 15 Dec 2026 23:59 UTC
