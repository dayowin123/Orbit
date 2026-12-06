# Orbit

**Save together in dollars, pay in the crypto you hold, priced live by CoinGecko.**
Orbit is a native Android app for the Solana Seeker. Friends and family form **Circles**: everyone puts in the same **dollar share** each week (say, $20) and members take turns collecting the whole pot. Each member pays their share in **USDC, USDT, SOL, BTC (cbBTC) or ETH (whETH) on Solana**. At pay time Orbit fetches the live CoinGecko price, works out the exact token amount, and records the payment's dollar value on chain, so the pot is always tracked in US dollars. Orbit also has a voice assistant, a Prices watch view and a home-screen widget showing your Circle pot in USD.

Built for the **CoinGecko x Superteam "Long Tail" hackathon, Seeker Mobile Apps track**.

> **APK download:** _GitHub release link goes here once built_ → `https://github.com/dayowin123/orbit/releases/latest`
> **Demo video:** _link goes here_

---

## Features

|                        |                                                                                                                                                                                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Dollar Circles**     | A Circle is set in US dollars ("$20 a week"). Members collect in turn. No server, no smart contract: a Circle is defined by its invite (QR code or `orbit://join` link).                                                                                                                                     |
| **Pay in any token**   | Pick USDC, USDT, SOL, cbBTC or whETH. Orbit quotes the live CoinGecko price ("1 SOL = $187.42 · Price data by CoinGecko"), converts your dollar share to an exact amount rounded up to the token's decimals, refreshes the quote every 60 s, and sends it with Mobile Wallet Adapter plus a verifiable memo. |
| **Pot value card**     | The pot in USD: credited at the dollar value each member paid, what it is worth now at live prices, and each member's contribution by token. Every payment's quoted price is cross-checked against CoinGecko's price history (✓ or ⚠).                                                                       |
| **Prices**             | Live USD prices and 7-day sparklines for BTC, ETH, LTC, SOL, SKR, USDC and USDT. Litecoin and native BTC/ETH are watch-only (see [docs/TOKENS.md](./docs/TOKENS.md)).                                                                                                                                        |
| **Wallet**             | SOL and every SPL / Token-2022 holding valued in USD, each with a 7-day CoinGecko sparkline. Long-tail tokens CoinGecko does not list are priced from GeckoTerminal onchain data.                                                                                                                            |
| **Reminders**          | Local notifications (no Firebase): your share is due tomorrow, you collect today, a member paid ("Sam paid $20.00 in SOL"). A background task checks the chain about every 30 minutes.                                                                                                                       |
| **Voice**              | _"How much is my wallet worth?"_, _"Price of litecoin"_, _"When is my circle payout?"_, _"Pay my circle in SOL"_, _"Send 0.1 SOL to Sam"_. Orbit answers out loud. Every payment opens the confirm screen before your wallet signs.                                                                          |
| **Home-screen widget** | Wallet value, current Circle pot in USD (contributed / target · live value), SKR price with 24h change, your next Circle payment or payout, and a ◆ Seeker Genesis badge.                                                                                                                                    |

Tabs: **Home · Circles · Wallet · Voice · Settings**, plus **Prices** (from Home and Wallet).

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

- **Cloudflare Workers:** `cd proxy && npx wrangler deploy`, then `npx wrangler secret put COINGECKO_API_KEY`.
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

| Endpoint                                                                                                         | Used for                                                                                                                                                | Where                                |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `GET /simple/price?ids=…&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true&precision=full` | **Pay-time quotes**: dollar share → exact USDC/USDT/SOL/cbBTC/whETH amount; the pot's live value; payable-token prices on Home; SKR price; voice prices | Confirm, Circle, Home, Voice, Widget |
| `GET /coins/{id}/market_chart?vs_currency=usd&days=30`                                                           | **Cross-check** each contribution's quoted price against CoinGecko's history at that time (✓ / ⚠ with % deviation)                                      | Circle pot card                      |
| `GET /coins/{id}/market_chart?vs_currency=usd&days=7`                                                            | 7-day sparkline per held token                                                                                                                          | Wallet                               |
| `GET /coins/markets?vs_currency=usd&ids=…&sparkline=true&price_change_percentage=24h`                            | Prices watch view: BTC, ETH, LTC, SOL, SKR, USDC, USDT with 24h change and 7-day sparklines                                                             | Prices                               |
| `GET /simple/token_price/solana?contract_addresses=…&vs_currencies=usd`                                          | Price any other SPL token in the wallet by mint                                                                                                         | Wallet                               |
| `GET /onchain/simple/networks/solana/token_price/{mints}`                                                        | GeckoTerminal onchain USD price for long-tail tokens CoinGecko does not list                                                                            | Wallet                               |
| `GET /search?query=…`                                                                                            | Resolve a spoken token name ("price of bonk") to a CoinGecko id                                                                                         | Voice                                |
| `GET /ping`                                                                                                      | Proxy health test                                                                                                                                       | Settings                             |
| `GET /coins/{id}` (build time, not in the app)                                                                   | `detail_platforms.solana` verified every mint and decimals before hard-coding ([docs/TOKENS.md](./docs/TOKENS.md))                                      | `lib/tokens.ts`                      |

**Everything is in US dollars.** Circle shares, pot values, wallet value and prices all use CoinGecko's `usd` field.

**Attribution:** every screen and the widget that shows CoinGecko data displays **"Price data by CoinGecko"** linking to `https://www.coingecko.com?utm_source=orbit&utm_medium=referral`; the confirm screen shows it right next to the quote ("1 SOL = $187.42 · Price data by CoinGecko"); onchain prices also credit GeckoTerminal.

## How Solana Mobile is used

- **Mobile Wallet Adapter** (`@wallet-ui/react-native-web3js`, from the official `npx solana-mobile create` Expo template): connect, and sign-and-send for every Circle contribution (native SOL transfer or SPL `transferChecked` + `orbit:v2` memo) and voice payment. Works with Seed Vault on Seeker and with the free **Fake Wallet** for testing.
- **Multi-token payments on Solana**: the token registry gates tokens per network (devnet: SOL + USDC; mainnet: USDC, USDT, SOL, cbBTC, whETH). All SPL mints are classic SPL Token accounts verified on mainnet RPC.
- **Seeker Genesis Token**: on mainnet Orbit reads the wallet's Token-2022 accounts and marks a mint as an SGT only when its `TokenGroupMember.group` **and** `MetadataPointer.metadataAddress` both equal `GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te` and the balance is non-zero. The badge is cosmetic; Orbit gates nothing on it (Solana Mobile recommends server-side checks for anything that grants rewards).
- **SKR**: mint `SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3`, CoinGecko id `seeker`, shown on Home, Prices and the widget.
- **Native Android**: Expo / React Native (no webview), home-screen widget with the Circle pot in USD, local notifications, background task, camera QR scanning, on-device speech recognition and text-to-speech, SVG sparklines.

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
2. Install the Orbit APK, open **Settings** and make sure **Network = Devnet** (default).
3. **Wallet → Connect wallet**. Copy your address.
4. Get free devnet SOL at **https://faucet.solana.com** (pays fees, and you can pay a share in SOL).
5. Optional: get free devnet USDC at **https://faucet.circle.com** (choose _Solana Devnet_). Orbit's devnet USDC mint is `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`.
6. **Circles → New Circle**: name it, share e.g. `$1`, first round = today, add a second wallet (a second Fake Wallet account or a friend's address). Create.
7. On the second phone (or after switching accounts) scan the QR from the Circle screen, tap **Add Circle**, then **Pay your $1.00 share**. Pick **SOL**: the screen shows "1 SOL = $… · Price data by CoinGecko", the exact SOL amount, a 60 s countdown and the memo. Approve in the wallet.
8. Back on the first phone, pull to refresh: the member shows ✓ "$1.00 in SOL", and the **Pot value** card shows the pot in USD, what it is worth now, the SOL line and "✓ matches CoinGecko". Add the **Orbit widget**: it shows the pot in USD.
9. Voice tab: try _"pay my circle in USDC"_ and _"price of litecoin"_. Open **Prices** from Home to see BTC, ETH and LTC with 7-day sparklines.

On **mainnet** (Settings → Network) the token chips add USDT, cbBTC and whETH.

---

## Tests

```bash
npm test              # jest (100 tests): token registry, quotes (rounding, expiry), v2 memos, multi-token payment verification,
                      #   USD pot ledger + price cross-check, sparklines, round math, invites, intents, pricing, genesis, reminders
npm run proxy:test    # node --test (14 tests): allowlist incl. the pay-flow calls, demo/pro upstream, caching/TTL, errors, no key leakage
npm run typecheck
npm run lint:check
```

## Screenshots

See [`docs/screenshots/`](./docs/screenshots/) (to be added from a real device).

## Hackathon note

Orbit was built from scratch during the hackathon window, starting **1 December 2026**, on top of the official Solana Mobile Expo template (`npx solana-mobile@latest create`).

## License

Apache-2.0 (inherited from the Solana Mobile template).
