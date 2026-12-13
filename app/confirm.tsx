import { useQueryClient } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Linking, Pressable } from 'react-native'
import { Body, Button, Card, Display, ErrorCard, ErrorText, H2, Muted, Num, Row, Screen, Text } from '@/components/ui'
import { Icon } from '@/components/icon'
import { colors } from '@/constants/theme'
import { ConnectCard } from '@/components/connect-card'
import { useSettings } from '@/components/settings-provider'
import {
  useCirclePayments,
  useCircles,
  useLabels,
  useMarket,
  usePortfolio,
  useQuote,
  useWalletAddress,
} from '@/services/hooks'
import { balanceProblem, CoinOption, coinStates, pickDefaultCoin } from '@/lib/coin-pick'
import { TransferRequest, useTokenTransfer } from '@/services/pay'
import { speak } from '@/services/tts'
import { markRoundPaid } from '@/services/storage'
import { amountForRound, recipientForRound, toBaseUnits } from '@/lib/circle/rounds'
import { buildMemo } from '@/lib/memo'
import { isValidAddress, shortAddress } from '@/lib/address'
import { COINGECKO_ATTRIBUTION, explorerTxUrl } from '@/lib/config'
import { formatUsd, formatUsdCents, usdPrice } from '@/lib/pricing'
import { amountForUsd, isPriceStale, isQuoteExpired, priceLabel, Quote, VOLATILE_BUFFER_BPS } from '@/lib/quote'
import { deploymentOf, getPayToken, isPayable, PayTokenSymbol, tokensFor } from '@/lib/tokens'
import { friendlyError } from '@/lib/net-errors'

type Params = {
  kind: 'contribute' | 'send'
  circleId?: string
  round?: string
  token?: string
  to?: string
  amount?: string
  name?: string
  speak?: string
}

function defaultToken(wanted: string | undefined): PayTokenSymbol {
  if (wanted && isPayable(wanted)) return wanted as PayTokenSymbol
  return tokensFor()[0].symbol
}

const errorMessage = (e: unknown) => friendlyError(e)

function Done({ signature, pending, onDone }: { signature: string; pending: boolean; onDone: () => void }) {
  return (
    <Card style={{ alignItems: 'center', gap: 10 }}>
      <Icon name={pending ? 'refresh' : 'check'} size={28} color={pending ? colors.amber : colors.green} />
      <Body style={{ fontWeight: '600' }}>
        {pending ? 'Sent, waiting for confirmation' : 'Payment confirmed on chain'}
      </Body>
      {pending ? <Muted>Your wallet broadcast it. It usually confirms within a minute.</Muted> : null}
      <Button
        title="View on explorer"
        icon="external"
        variant="secondary"
        onPress={() => Linking.openURL(explorerTxUrl(signature))}
      />
      <Button title="Done" onPress={onDone} style={{ alignSelf: 'stretch' }} />
    </Card>
  )
}

/**
 * Every outgoing payment passes through this screen: the user sees recipient,
 * token, amount, live CoinGecko price, network (Solana mainnet) and memo before Mobile Wallet
 * Adapter asks the wallet to sign.
 */
export default function ConfirmScreen() {
  const p = useLocalSearchParams<Params>()
  const me = useWalletAddress()
  if (!me)
    return (
      <Screen>
        <ConnectCard />
      </Screen>
    )
  return p.kind === 'contribute' ? <Contribute p={p} me={me} /> : <Send p={p} />
}

function Contribute({ p, me }: { p: Params; me: string }) {
  const router = useRouter()
  const { settings } = useSettings()
  const say = (text: string) => {
    if (settings.voiceReplies) speak(settings.proxyUrl, text).catch(() => false)
  }
  const { circles } = useCircles()
  const { labels } = useLabels()
  const transfer = useTokenTransfer()
  const qc = useQueryClient()
  const circle = circles.find((c) => c.id === p.circleId)
  const round = Number(p.round)
  const share = circle && round >= 1 ? amountForRound(circle, round) : null
  const portfolio = usePortfolio()
  const market = useMarket()
  // Balance per payable coin (Phantom) and what the share costs in it at the live price.
  const options: CoinOption[] = tokensFor().map((t) => {
    const d = t.networks.mainnet!
    const h = portfolio.data?.holdings.find((x) => x.mint === (d.mint ?? 'SOL'))
    const price = market.data ? usdPrice(market.data, t.coingeckoId) : null
    let needRaw: bigint | null = null
    try {
      if (share && price) needRaw = amountForUsd(share, price, d.decimals, t.stable ? 0 : VOLATILE_BUFFER_BPS)
    } catch {}
    return {
      symbol: t.symbol,
      balanceRaw: portfolio.data ? BigInt(h?.amountRaw ?? '0') : null,
      needRaw,
      decimals: d.decimals,
    }
  })
  const solRaw = portfolio.data ? BigInt(portfolio.data.holdings.find((x) => x.mint === 'SOL')?.amountRaw ?? '0') : null
  const states = coinStates(options, solRaw)
  const [picked, setToken] = useState<PayTokenSymbol | null>(null)
  const token = picked ?? pickDefaultCoin(states, p.token && isPayable(p.token) ? p.token : null)
  const tokenState = states.find((x) => x.symbol === token)
  const payments = useCirclePayments(circle)
  // While the wallet signs (and after success) the quote is frozen so the memo and amount on screen match the tx.
  const [locked, setLocked] = useState<Quote | null>(null)
  const q = useQuote(locked ? null : token, share)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [signature, setSignature] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  let problem: string | null = null
  let recipient: string | null = null
  if (!circle) problem = 'Circle not found on this phone'
  else if (!circle.members.includes(me)) problem = 'Your connected wallet is not a member of this Circle'
  else if (!(share && share > 0)) problem = 'This Circle has no dollar share set, so there is nothing to pay'
  else {
    recipient = recipientForRound(circle, round)
    if (recipient === me) problem = 'You collect this round, so there is nothing to pay'
    else if (payments.data?.some((x) => x.round === round && x.payer === me)) problem = 'You already paid this round'
  }
  const dep = deploymentOf(token)
  const quote = locked ?? q.quote
  const memo =
    circle && quote && recipient
      ? buildMemo({
          circleId: circle.id,
          round,
          member: me,
          usd: share!,
          token,
          priceUsd: quote.priceUsd,
          ts: Math.floor(quote.quotedAt / 1000),
        })
      : null
  const recipientName = recipient ? labels[recipient] || shortAddress(recipient) : ''

  const approve = async () => {
    if (!circle || !recipient || !quote || !memo) return
    if (isQuoteExpired(quote)) {
      q.refresh()
      setError(new Error('The price quote expired. A fresh CoinGecko price is loading, then approve again.'))
      return
    }
    // Check the balance before Phantom opens, so it never shows a payment that cannot go through.
    const opt = options.find((o) => o.symbol === token)
    const short = opt ? balanceProblem(opt, solRaw, quote.amountRaw) : null
    if (short) {
      setError(new Error(short))
      return
    }
    setBusy(true)
    setError(null)
    setLocked(quote)
    try {
      const req: TransferRequest = {
        recipient,
        mint: dep.mint,
        decimals: dep.decimals,
        amountRaw: quote.amountRaw,
        memo,
      }
      const res = await transfer(req)
      setSignature(res.signature)
      setPending(res.status === 'pending')
      // Home's Pay now row goes away at once; the chain read confirms it.
      await markRoundPaid(circle.id, round, me, res.signature).catch(() => null)
      qc.invalidateQueries({ queryKey: ['paid-marks'] })
      payments.refetch()
      setTimeout(() => qc.invalidateQueries({ queryKey: ['payments', circle.id] }), 6000)
      if (p.speak === '1') say(`Done. You paid your ${share} dollar share in ${token} to ${recipientName}.`)
    } catch (e) {
      setLocked(null)
      setError(e)
      if (p.speak === '1') say('The payment did not go through.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen>
      {circle ? (
        <Card>
          <Muted>
            {circle.name} · round {round} · to {recipientName}
          </Muted>
          <Display>{formatUsdCents(share ?? 0)}</Display>
          <Muted>Your share, set in US dollars. Pay it in a coin you hold:</Muted>
          <Row style={{ flexWrap: 'wrap', justifyContent: 'flex-start', gap: 8 }}>
            {states.map((t) => {
              const on = token === t.symbol
              return (
                <Pressable
                  key={t.symbol}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on, disabled: t.disabled }}
                  accessibilityLabel={t.note ? `${t.symbol}. ${t.note}` : t.symbol}
                  disabled={t.disabled || !!locked}
                  onPress={() => setToken(t.symbol)}
                  style={{
                    paddingVertical: 8,
                    paddingHorizontal: 14,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: on ? colors.accent : colors.border,
                    backgroundColor: on ? colors.accentSoft : 'transparent',
                    opacity: t.disabled ? 0.4 : 1,
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '600', color: on ? colors.text : colors.muted }}>
                    {t.symbol}
                  </Text>
                </Pressable>
              )
            })}
          </Row>
          {tokenState?.note ? (
            <Muted style={{ color: colors.amber }}>{tokenState.note}</Muted>
          ) : states.every((x) => x.disabled) ? null : portfolio.isLoading ? (
            <Muted>Checking your balances…</Muted>
          ) : null}
          {states.length && states.every((x) => x.disabled) ? (
            <Muted style={{ color: colors.amber }}>
              Phantom does not hold enough of any coin for this share. Add SOL or USDC to Phantom, then come back.
            </Muted>
          ) : null}
        </Card>
      ) : null}

      {circle ? (
        <Card>
          <H2>You send</H2>
          <Num style={{ fontSize: 24, lineHeight: 30, fontWeight: '600' }}>
            {quote ? `${quote.amount} ${token}` : q.loading ? 'Getting live price…' : '—'}
          </Num>
          {quote ? (
            <>
              <Body>
                {priceLabel(token, quote.priceUsd)} ·{' '}
                <Muted onPress={() => Linking.openURL(COINGECKO_ATTRIBUTION.url)}>{COINGECKO_ATTRIBUTION.text}</Muted>
              </Body>
              <Muted>
                {locked
                  ? 'Quote used for this payment.'
                  : q.expired || q.loading
                    ? 'Refreshing price…'
                    : `Quote valid for ${q.secondsLeft}s, then refreshed automatically.`}
              </Muted>
              {quote.bufferBps > 0 ? (
                <Muted>
                  Includes a {VOLATILE_BUFFER_BPS / 100}% buffer for price moves while you sign (≈{' '}
                  {formatUsd(quote.valueUsd)}). The payout is credited {formatUsd(quote.usd)}.
                </Muted>
              ) : (
                <Muted>Stablecoin: priced at its live CoinGecko rate, rounded up to the smallest unit.</Muted>
              )}
              {isPriceStale(quote) ? (
                <Body style={{ color: colors.amber }}>
                  CoinGecko last updated this price{' '}
                  {Math.round((quote.quotedAt - (quote.priceUpdatedAt ?? quote.quotedAt)) / 60_000)} min ago. The market
                  may have moved.
                </Body>
              ) : null}
            </>
          ) : null}
          <ErrorText error={q.error} />
          <Row>
            <Muted>Network</Muted>
            <Body>Solana mainnet</Body>
          </Row>
          <Row>
            <Muted>To</Muted>
            <Body>{recipient ? shortAddress(recipient, 6) : '—'}</Body>
          </Row>
          {memo ? (
            <>
              <Muted>On-chain memo (anyone can verify it):</Muted>
              <Muted style={{ fontFamily: 'monospace', fontSize: 12 }}>{memo}</Muted>
            </>
          ) : null}
          <Muted>
            A small SOL network fee applies.{' '}
            {dep.mint
              ? `If the collector has no ${token} account yet, your wallet also pays a one-time rent deposit.`
              : ''}
          </Muted>
        </Card>
      ) : null}

      {problem && !signature ? <ErrorText error={problem} /> : null}
      {error && !signature ? (
        <ErrorCard title="Payment not sent" message={errorMessage(error)} onRetry={approve} retryLabel="Try again" />
      ) : null}
      {signature ? (
        <Done signature={signature} pending={pending} onDone={() => router.back()} />
      ) : (
        <>
          <Button
            title={quote ? `Approve ${quote.amount} ${token} in wallet` : 'Approve in wallet'}
            loading={busy}
            disabled={!quote || !!problem || q.loading || !!tokenState?.disabled}
            onPress={approve}
          />
          <Button title="Cancel" variant="secondary" onPress={() => router.back()} />
        </>
      )}
    </Screen>
  )
}

function Send({ p }: { p: Params }) {
  const router = useRouter()
  const { settings } = useSettings()
  const say = (text: string) => {
    if (settings.voiceReplies) speak(settings.proxyUrl, text).catch(() => false)
  }
  const { labels } = useLabels()
  const transfer = useTokenTransfer()
  const market = useMarket()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [signature, setSignature] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const symbol = defaultToken(p.token ?? 'USDC')
  const dep = deploymentOf(symbol)
  const amount = Number(p.amount)

  let problem: string | null = null
  if (p.token && !isPayable(p.token)) problem = `Teza8 cannot send ${p.token}`
  else if (!p.to || !isValidAddress(p.to)) problem = 'Recipient address is not valid'
  else if (!(amount > 0)) problem = 'Amount must be more than zero'
  const price = market.data ? usdPrice(market.data, getPayToken(symbol)!.coingeckoId) : null
  const recipientName = p.to ? p.name || labels[p.to] || shortAddress(p.to) : ''

  const go = async () => {
    if (problem || !p.to) return
    setBusy(true)
    setError(null)
    try {
      const res = await transfer({
        recipient: p.to,
        mint: dep.mint,
        decimals: dep.decimals,
        amountRaw: toBaseUnits(amount, dep.decimals),
      })
      setSignature(res.signature)
      setPending(res.status === 'pending')
      if (p.speak === '1') say(`Done. You sent ${amount} ${symbol} to ${recipientName}.`)
    } catch (e) {
      setError(e)
      if (p.speak === '1') say('The payment did not go through.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen>
      <Card>
        <Muted>Send {symbol}</Muted>
        <Display>
          {amount > 0 ? amount : '—'} {symbol}
        </Display>
        {price !== null && amount > 0 ? (
          <Muted>
            ≈ {formatUsd(amount * price)} · {priceLabel(symbol, price)} · {COINGECKO_ATTRIBUTION.text}
          </Muted>
        ) : null}
        <Row>
          <Muted>To</Muted>
          <Body>{recipientName}</Body>
        </Row>
        {p.to ? (
          <Row>
            <Muted>Address</Muted>
            <Body>{shortAddress(p.to, 6)}</Body>
          </Row>
        ) : null}
        <Row>
          <Muted>Network</Muted>
          <Body>Solana mainnet</Body>
        </Row>
        <Muted>A small SOL network fee applies.</Muted>
      </Card>
      {problem ? <ErrorText error={problem} /> : null}
      {error && !signature ? (
        <ErrorCard title="Payment not sent" message={errorMessage(error)} onRetry={go} retryLabel="Try again" />
      ) : null}
      {signature ? (
        <Done signature={signature} pending={pending} onDone={() => router.back()} />
      ) : (
        <>
          <Button title="Approve in wallet" loading={busy} disabled={!!problem} onPress={go} />
          <Button title="Cancel" variant="secondary" onPress={() => router.back()} />
        </>
      )}
    </Screen>
  )
}
