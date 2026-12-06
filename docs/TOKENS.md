# Payment tokens: verification record

Orbit Circles are set in **US dollars**. A member pays their dollar share in any token the registry (`lib/tokens.ts`) allows on the Circle's network, converted at the live CoinGecko USD price.

Every mint address, CoinGecko id and decimals value below was checked on **6 December 2026**, before it was hard-coded:

1. **CoinGecko** `GET https://api.coingecko.com/api/v3/coins/{id}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`, fields `platforms.solana` and `detail_platforms.solana.decimal_place`.
2. **CoinGecko** `GET https://api.coingecko.com/api/v3/coins/list?include_platform=true` (21,008 coins) to search for any Litecoin token on Solana.
3. **Solana mainnet RPC** `getAccountInfo(<mint>, { encoding: "jsonParsed" })` on `https://api.mainnet-beta.solana.com`, fields `owner` (token program) and `data.parsed.info.decimals`.

## Payable tokens

| Symbol in Orbit | CoinGecko id           | Network          | Mint                                           | Decimals (CoinGecko / chain) | Token program                                 |
| --------------- | ---------------------- | ---------------- | ---------------------------------------------- | ---------------------------- | --------------------------------------------- |
| USDC            | `usd-coin`             | mainnet          | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | 6 / 6                        | `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA` |
| USDC            | `usd-coin` (price)     | devnet           | `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` | – / 6                        | `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA` |
| USDT            | `tether`               | mainnet          | `Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB` | 6 / 6                        | `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA` |
| SOL             | `solana`               | mainnet + devnet | native (System Program transfer)               | 9 (lamports)                 | –                                             |
| cbBTC           | `coinbase-wrapped-btc` | mainnet          | `cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij`  | 8 / 8                        | `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA` |
| whETH           | `ethereum-wormhole`    | mainnet          | `7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs` | 8 / 8                        | `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA` |

Sources:

- USDC: https://api.coingecko.com/api/v3/coins/usd-coin → `detail_platforms.solana = { decimal_place: 6, contract_address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" }`. Devnet mint from Circle's docs, https://developers.circle.com/stablecoins/usdc-contract-addresses, decimals read from devnet RPC (`https://api.devnet.solana.com`).
- USDT: https://api.coingecko.com/api/v3/coins/tether → `Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB`, 6.
- SOL: https://api.coingecko.com/api/v3/coins/solana (native asset, no `platforms.solana` mint). Paid as native SOL, not wrapped SOL.
- cbBTC: https://api.coingecko.com/api/v3/coins/coinbase-wrapped-btc → `cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij`, 8. Mainnet supply at check time ≈ 3,274 BTC.
- whETH: https://api.coingecko.com/api/v3/coins/ethereum-wormhole → `7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs`, 8. Mainnet supply at check time ≈ 49,081 ETH.
- Already verified earlier and re-checked: SKR `SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3` (id `seeker`, 6 decimals). SKR is priced and shown, but it is not a Circle payment token.

**Why cbBTC for Bitcoin:** both `coinbase-wrapped-btc` (cbBTC) and `wrapped-btc-wormhole` (Wormhole WBTC, `3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh`, 8 decimals) are listed by CoinGecko on Solana. Orbit uses cbBTC: it is natively issued on Solana by Coinbase (1:1 BTC-backed, no bridge hop) and had the larger Solana supply at check time (≈ 3,274 vs ≈ 2,535 BTC). Wormhole WBTC is not accepted, so a Circle has exactly one "BTC" token.

**Why whETH for Ether:** `ethereum-wormhole` is CoinGecko's listing for Wormhole-bridged ETH, the most widely held ETH representation on Solana.

## Network gating

Devnet only has native SOL and Circle's devnet USDC in practice, so `tokensFor('devnet')` returns **USDC and SOL**. Mainnet returns **USDC, USDT, SOL, cbBTC, whETH**. Devnet SOL and devnet USDC are priced at the real CoinGecko `solana` and `usd-coin` prices so the judges' demo shows live pricing end to end. The registry test (`__tests__/tokens.test.ts`) pins every value above.

## Litecoin (LTC): watch only

- `GET /coins/litecoin` returns `platforms: { "": "" }` — Litecoin has **no Solana contract on CoinGecko**.
- Searching `/coins/list?include_platform=true` for Litecoin-named coins finds only `binance-peg-litecoin` (BNB Smart Chain) and two unrelated Solana memecoins (`chikun-litecoin-mascot`, `litecoin-mascot`, both pump.fun mints). Neither is a Litecoin-backed token.

There is no well-established LTC token on Solana, so **Orbit does not accept LTC as payment**. LTC is shown in the **Prices** watch view (`app/prices.tsx`) with its live USD price, 24h change and 7-day sparkline, next to native **BTC** (`bitcoin`) and **ETH** (`ethereum`), which also live on their own chains. The Prices view tells the user to pay with cbBTC / whETH on Solana instead; for LTC it says it is a price only.

## How a payment is priced and verified

1. Confirm screen: member picks a token → `GET /simple/price?ids=<id>&vs_currencies=usd&include_last_updated_at=true&precision=full` via the proxy.
2. `lib/quote.ts` keeps the CoinGecko price to 12 significant digits (the exact string written to the memo, so payer and verifier compute the same amount) and turns the dollar share into base units with bigint maths, **rounded up**, plus a 0.5% buffer on volatile tokens (SOL, cbBTC, whETH; none on stablecoins). The quote expires after 60 s and is refetched automatically. A price whose CoinGecko `last_updated_at` is more than 5 minutes old is flagged.
3. The transfer carries the memo `orbit:v2 c=<circle> r=<round> m=<member> usd=<share> tok=<symbol> px=<price> ts=<unix>`.
4. `lib/chain/payments.ts` counts it only if the signer is the memo's member, the token and mint match the registry for that network, the destination is the round's collector (wallet for SOL, associated token account for SPL), `usd ≥ share`, `amount × px ≥ usd` (same rounding as the quote), and the quote landed within 10 minutes.
5. The Circle screen cross-checks each `px` against CoinGecko's own history (`/coins/{id}/market_chart?days=30`) and shows ✓ or a ⚠ with the deviation if it is more than 5% off.
