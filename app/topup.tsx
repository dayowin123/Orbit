import { useQueryClient } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { ConnectCard } from '@/components/connect-card'
import { Sheet } from '@/components/sheet'
import { Body, Button, Chip, ErrorText, Field, Muted, Row, Text } from '@/components/ui'
import { colors, space } from '@/constants/theme'
import { usePortfolio, useWalletAddress } from '@/services/hooks'
import { useTokenTransfer } from '@/services/pay'
import { useTeza8Portfolio, useTeza8Wallet } from '@/services/teza8-wallet'
import { friendlyError } from '@/lib/net-errors'
import { baseUnitsToDecimal, sanitizeAmountInput, typedToBaseUnits } from '@/lib/send'
import { deploymentOf } from '@/lib/tokens'
import { feeTipFor, topUpCheck, TOPUP_COINS, TopUpCoin } from '@/lib/topup'

/**
 * Top up: moves SOL or USDC from Phantom to the Teza8 Wallet with one Phantom approval. A USDC top
 * up also carries a little SOL when the Teza8 Wallet has none, so it can pay its network fees.
 */
export default function TopUpSheet() {
  const me = useWalletAddress()
  const { address } = useTeza8Wallet()
  return (
    <Sheet title="Top up Teza8 Wallet">
      {me && address ? (
        <TopUpForm phantom={me} teza8={address} />
      ) : (
        <View style={{ paddingTop: 8 }}>{me ? <Muted>Setting up your Teza8 Wallet…</Muted> : <ConnectCard />}</View>
      )}
    </Sheet>
  )
}

function TopUpForm({ phantom, teza8 }: { phantom: string; teza8: string }) {
  const params = useLocalSearchParams<{ coin?: string; amount?: string }>()
  const router = useRouter()
  const qc = useQueryClient()
  const source = usePortfolio()
  const target = useTeza8Portfolio()
  const transfer = useTokenTransfer()
  const [coin, setCoin] = useState<TopUpCoin>(params.coin === 'USDC' ? 'USDC' : 'SOL')
  const [text, setText] = useState(params.amount ? sanitizeAmountInput(String(params.amount), 6) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  const dep = deploymentOf(coin)
  const raw = (h?: { mint: string; amountRaw?: string }[]) =>
    BigInt(h?.find((x) => x.mint === (dep.mint ?? 'SOL'))?.amountRaw ?? '0')
  const phantomBal = raw(source.data?.holdings)
  const teza8Sol = BigInt(target.data?.holdings.find((h) => h.mint === 'SOL')?.amountRaw ?? '0')
  const amountRaw = typedToBaseUnits(text, 'coin', null, dep.decimals)
  const tip = feeTipFor(coin, teza8Sol)
  const check = topUpCheck({
    coin,
    amountRaw,
    phantomBalanceRaw: phantomBal,
    teza8SolRaw: teza8Sol,
    phantomSolRaw: BigInt(source.data?.holdings.find((h) => h.mint === 'SOL')?.amountRaw ?? '0'),
  })

  const go = async () => {
    if (!check.ok || amountRaw === null) return
    setBusy(true)
    setError(null)
    try {
      const res = await transfer({
        recipient: teza8,
        mint: dep.mint,
        decimals: dep.decimals,
        amountRaw,
        tipLamports: tip > 0n ? tip : undefined,
      })
      setDone(res.signature)
      qc.invalidateQueries({ queryKey: ['portfolio'] })
      qc.invalidateQueries({ queryKey: ['activity'] })
      setTimeout(() => qc.invalidateQueries({ queryKey: ['portfolio'] }), 8000)
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  if (done)
    return (
      <View style={{ gap: space.md, paddingTop: space.lg, alignItems: 'center' }}>
        <Text style={{ fontSize: 20, fontWeight: '600' }}>Top up sent</Text>
        <Muted style={{ textAlign: 'center' }}>
          {baseUnitsToDecimal(amountRaw ?? 0n, dep.decimals)} {coin} is on its way to your Teza8 Wallet.
        </Muted>
        <Button title="Done" onPress={() => router.back()} style={{ alignSelf: 'stretch' }} />
      </View>
    )

  return (
    <View style={{ gap: space.md }}>
      <Row style={{ justifyContent: 'flex-start', gap: space.xs }}>
        {TOPUP_COINS.map((c) => (
          <Chip key={c} label={c} active={coin === c} onPress={() => (setCoin(c), setText(''))} />
        ))}
      </Row>
      <Field
        label={`Amount in ${coin}`}
        value={text}
        onChangeText={(v) => setText(sanitizeAmountInput(v, dep.decimals))}
        keyboardType="decimal-pad"
        placeholder={coin === 'SOL' ? '0.05' : '5'}
      />
      <Row>
        <Muted>In Phantom</Muted>
        <Body>
          {baseUnitsToDecimal(phantomBal, dep.decimals)} {coin}
        </Body>
      </Row>
      {tip > 0n ? (
        <Muted>Adds {baseUnitsToDecimal(tip, 9)} SOL so your Teza8 Wallet can pay its network fees.</Muted>
      ) : null}
      {!check.ok && text ? <Text style={{ fontSize: 13, color: colors.red }}>{check.error}</Text> : null}
      {error ? <ErrorText error={error} /> : null}
      <Button
        title={busy ? 'Approve in Phantom' : 'Top up with Phantom'}
        loading={busy}
        disabled={!check.ok}
        onPress={go}
      />
      <Muted style={{ textAlign: 'center' }}>
        From Phantom ({phantom.slice(0, 4)}…) to Teza8 Wallet. One approval.
      </Muted>
    </View>
  )
}
