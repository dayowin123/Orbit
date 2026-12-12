import * as Clipboard from 'expo-clipboard'
import { useQueryClient } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { Image, Linking, Pressable, ScrollView, StyleSheet, TextInput as RNTextInput, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Path } from 'react-native-svg'
import { Avatar } from '@/components/avatar'
import { ConnectCard } from '@/components/connect-card'
import { Icon } from '@/components/icon'
import { MotionButton, SendGlyph } from '@/components/send-receive'
import { Sheet, useSheetBottomPad } from '@/components/sheet'
import { Button, Text } from '@/components/ui'
import { colors, fonts } from '@/constants/theme'
import { useCircleMeta, useCircles, useCoinMarkets, useLabels, usePortfolio, useWalletAddress } from '@/services/hooks'
import { useTokenTransfer } from '@/services/pay'
import { AuthCancelled, sendFromTeza8, useTeza8Portfolio, useTeza8Wallet } from '@/services/teza8-wallet'
import { cancelScan, expectScan } from '@/services/scan-bus'
import { shortAddress } from '@/lib/address'
import { avatarForAddress } from '@/lib/avatars'
import {
  baseUnitsToDecimal,
  checkAmount,
  checkRecipient,
  convertAmountText,
  formatCoinBalance,
  formatUsdShort,
  maxSendableRaw,
  NETWORK_FEE_USD,
  parseRecipient,
  recentMembers,
  sanitizeAmountInput,
  SendableCoin,
  sendableCoins,
  solscanTxUrl,
  typedToBaseUnits,
} from '@/lib/send'
import { friendlyError } from '@/lib/net-errors'

type Params = { to?: string; amount?: string; token?: string; name?: string; from?: string }

const APath = Animated.createAnimatedComponent(Path)

/**
 * Send sheet (opens over Home): pick a coin, type an amount in the coin or in dollars, pick a
 * recipient (paste, scan, or a Circle member) and send with the connected wallet. Plain transfers,
 * no memo. SPL sends create the recipient's token account when it is missing.
 */
export default function SendSheet() {
  const me = useWalletAddress()
  return (
    <Sheet title="Send" scroll={me !== null}>
      {me ? (
        <SendForm me={me} />
      ) : (
        <View style={{ paddingTop: 8 }}>
          <ConnectCard />
        </View>
      )}
    </Sheet>
  )
}

function SendForm({ me }: { me: string }) {
  const params = useLocalSearchParams<Params>()
  const router = useRouter()
  const qc = useQueryClient()
  const phantomPortfolio = usePortfolio()
  const teza8 = useTeza8Wallet()
  const teza8Portfolio = useTeza8Portfolio()
  // Sends go from the Teza8 Wallet by default (fingerprint, no app switch); Phantom is one tap away.
  const [fromChoice, setFrom] = useState<'teza8' | 'phantom' | null>(() =>
    params.from === 'phantom' ? 'phantom' : params.from === 'teza8' ? 'teza8' : null,
  )
  const from: 'teza8' | 'phantom' = fromChoice ?? (teza8.address ? 'teza8' : 'phantom')
  const portfolio = from === 'teza8' ? teza8Portfolio : phantomPortfolio
  const { circles } = useCircles()
  const { labels } = useLabels()
  const { meta } = useCircleMeta()
  const transfer = useTokenTransfer()
  const bottomPad = useSheetBottomPad()

  const coins = useMemo(() => sendableCoins(portfolio.data?.holdings ?? []), [portfolio.data])
  const markets = useCoinMarkets(coins.map((c) => c.coinId ?? ''))
  const icons = useMemo(() => new Map((markets.data ?? []).map((m) => [m.id, m.image])), [markets.data])

  // Prefill from Ask ("send 5 USDC to Sam").
  const [mintChoice, setMint] = useState<string | null>(null)
  const [unit, setUnit] = useState<'coin' | 'usd'>('coin')
  const [text, setText] = useState(() =>
    params.amount && Number(params.amount) > 0 ? sanitizeAmountInput(String(params.amount), 9) : '',
  )
  const [to, setTo] = useState(() => (params.to ? String(params.to) : ''))
  const [toName, setToName] = useState<string | null>(() => (params.to && params.name ? String(params.name) : null))
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ signature: string; pending: boolean; text: string } | null>(null)

  useEffect(() => () => cancelScan(), [])

  const wanted = params.token ? String(params.token).toUpperCase() : null
  const mint = mintChoice ?? (wanted ? coins.find((c) => c.symbol.toUpperCase() === wanted)?.mint : undefined) ?? 'SOL'
  const coin: SendableCoin = coins.find((c) => c.mint === mint) ?? coins[0]
  const isSol = coin.mint === 'SOL'
  const price = coin.priceUsd
  const amountRaw = typedToBaseUnits(text, unit, price, coin.decimals)
  const coinAmount = amountRaw !== null ? Number(baseUnitsToDecimal(amountRaw, coin.decimals)) : 0
  const amountCheck = checkAmount(amountRaw, coin.balanceRaw, isSol)
  const toCheck = checkRecipient(to, me)
  const canSend = amountCheck.ok && toCheck.ok && !busy
  const picks = useMemo(() => recentMembers(circles, me), [circles, me])

  const nameOf = (a: string) => {
    if (labels[a]) return labels[a]
    for (const c of circles) {
      const p = meta[c.id]?.profiles[a]
      if (p?.name) return p.name
    }
    return null
  }
  const avatarOf = (a: string) => {
    for (const c of circles) {
      const p = meta[c.id]?.profiles[a]
      if (p && p.avatar !== null && p.avatar !== undefined) return p.avatar
    }
    return avatarForAddress(a)
  }

  const chooseCoin = (m: string) => {
    if (m === mint) return
    setMint(m)
    setText('')
    setError(null)
  }
  const setRecipient = (raw: string) => {
    const r = parseRecipient(raw)
    if (!r) {
      setTo(raw.trim())
      setToName(null)
      setTouched(true)
      return
    }
    setTo(r.address)
    setToName(r.label ?? null)
    setTouched(true)
    if (r.splToken) {
      const c = coins.find((x) => x.mint === r.splToken)
      if (c) setMint(c.mint)
    } else if (r.amount !== undefined && /^solana:/i.test(raw.trim())) setMint('SOL')
    if (r.amount !== undefined) {
      setUnit('coin')
      setText(sanitizeAmountInput(String(r.amount), 9))
    }
  }
  const paste = async () => {
    const s = await Clipboard.getStringAsync().catch(() => '')
    if (s) setRecipient(s)
  }
  const scan = () => {
    expectScan((data) => setRecipient(data))
    router.push({ pathname: '/scan', params: { mode: 'address' } })
  }
  const max = () => {
    const raw = maxSendableRaw(coin.balanceRaw, isSol)
    setUnit('coin')
    setText(raw > 0n ? baseUnitsToDecimal(raw, coin.decimals) : '0')
  }
  const flip = () => {
    const next = unit === 'coin' ? 'usd' : 'coin'
    setText(convertAmountText(text, unit, price, coin.decimals))
    setUnit(next)
  }

  const send = async () => {
    setTouched(true)
    if (!canSend || amountRaw === null) return
    setBusy(true)
    setError(null)
    try {
      const req = {
        recipient: to.trim(),
        mint: isSol ? null : coin.mint,
        decimals: coin.decimals,
        amountRaw,
      }
      const res = from === 'teza8' ? await sendFromTeza8(req) : await transfer(req)
      const who = toName || nameOf(to.trim()) || shortAddress(to.trim())
      setDone({
        signature: res.signature,
        pending: res.status === 'pending',
        text: `${baseUnitsToDecimal(amountRaw, coin.decimals)} ${coin.symbol} to ${who}`,
      })
      qc.invalidateQueries({ queryKey: ['portfolio'] })
      qc.invalidateQueries({ queryKey: ['activity'] })
      setTimeout(() => qc.invalidateQueries({ queryKey: ['portfolio'] }), 8000)
    } catch (e) {
      if (!(e instanceof AuthCancelled)) setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  if (done)
    return (
      <ScrollView contentContainerStyle={{ paddingBottom: bottomPad }}>
        <SendDone {...done} onDone={() => router.back()} />
      </ScrollView>
    )

  const selected = toCheck.ok && to ? to.trim() : null
  const selectedName = selected ? toName || nameOf(selected) : null
  const usdValue = unit === 'coin' ? (price !== null ? coinAmount * price : null) : Number(text) || 0
  const showAmountError = !amountCheck.ok && text !== '' && amountCheck.error !== 'Enter an amount'
  const showToProblem = touched && to !== '' && (!toCheck.ok || toCheck.warning)
  // Not enough in the Teza8 Wallet: offer a top up from Phantom, or sending from Phantom instead.
  const short =
    from === 'teza8' &&
    !portfolio.isLoading &&
    (coin.balanceRaw === 0n ||
      (amountRaw !== null && amountRaw > 0n && !amountCheck.ok && amountCheck.error !== 'Enter an amount'))

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 16 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {teza8.address ? (
          <View style={st.from} accessibilityRole="tablist">
            {(['teza8', 'phantom'] as const).map((w) => {
              const on = from === w
              return (
                <Pressable
                  key={w}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    setFrom(w)
                    setMint(null)
                    setError(null)
                  }}
                  style={[st.fromTab, on && st.fromOn]}
                >
                  <Text style={[st.fromText, on && { color: colors.text }]}>
                    {w === 'teza8' ? 'From Teza8 Wallet' : 'From Phantom'}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        ) : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {coins.map((c) => {
            const on = c.mint === coin.mint
            const img = c.coinId ? icons.get(c.coinId) : undefined
            return (
              <Pressable
                key={c.mint}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${c.symbol}, ${formatCoinBalance(c.amount)}`}
                onPress={() => chooseCoin(c.mint)}
                style={[st.coin, on && st.coinOn]}
              >
                {img ? (
                  <Image source={{ uri: img }} style={st.coinImg} accessibilityIgnoresInvertColors />
                ) : (
                  <View style={[st.coinImg, st.coinFallback]}>
                    <Text style={{ fontSize: 11, fontFamily: fonts.semibold, color: colors.muted }}>
                      {c.symbol.slice(0, 1)}
                    </Text>
                  </View>
                )}
                <View>
                  <Text style={st.coinSym}>{c.symbol}</Text>
                  <Text style={st.coinBal}>{formatCoinBalance(c.amount)}</Text>
                </View>
              </Pressable>
            )
          })}
        </ScrollView>

        <View style={st.amountCard}>
          <View style={st.row}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
              {unit === 'usd' ? <Text style={st.big}>$</Text> : null}
              <RNTextInput
                value={text}
                onChangeText={(v) => setText(sanitizeAmountInput(v, unit === 'usd' ? 2 : coin.decimals))}
                placeholder="0"
                placeholderTextColor={colors.faint}
                keyboardType="decimal-pad"
                selectionColor={colors.accent}
                cursorColor={colors.accent}
                accessibilityLabel={unit === 'usd' ? 'Amount in dollars' : `Amount in ${coin.symbol}`}
                style={[st.big, st.bigInput]}
              />
              <Text style={st.unit}>{unit === 'usd' ? 'USD' : coin.symbol}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send the most you can"
              onPress={max}
              style={st.max}
            >
              <Text style={st.maxText}>Max</Text>
            </Pressable>
          </View>
          <View style={[st.row, { justifyContent: 'flex-start', gap: 6, marginTop: 6 }]}>
            <Text style={st.sub}>
              {unit === 'coin'
                ? formatUsdShort(usdValue)
                : `${amountRaw !== null ? baseUnitsToDecimal(amountRaw, coin.decimals) : '0'} ${coin.symbol}`}
            </Text>
            {price !== null ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={unit === 'coin' ? 'Type in dollars' : `Type in ${coin.symbol}`}
                onPress={flip}
                style={st.toggle}
              >
                <Icon name="swap" size={12} color="#B5B8C4" />
                <Text style={st.toggleText}>{unit === 'coin' ? 'USD' : coin.symbol}</Text>
              </Pressable>
            ) : null}
          </View>
          <View style={st.avail}>
            <Text style={st.sub}>Available</Text>
            <Text style={[st.sub, { fontVariant: ['tabular-nums'] }]}>
              {baseUnitsToDecimal(coin.balanceRaw, coin.decimals)} {coin.symbol}
            </Text>
          </View>
          {showAmountError && !amountCheck.ok ? <Text style={st.err}>{amountCheck.error}</Text> : null}
        </View>
        {short ? (
          <View style={st.short}>
            <Text style={{ fontSize: 13.5, color: colors.text }}>
              Your Teza8 Wallet has {formatCoinBalance(coin.amount)} {coin.symbol}.
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                title="Top up from Phantom"
                variant="secondary"
                style={{ flex: 1 }}
                onPress={() =>
                  router.push({
                    pathname: '/topup',
                    params: {
                      coin: coin.symbol === 'USDC' ? 'USDC' : 'SOL',
                      amount: amountRaw ? baseUnitsToDecimal(amountRaw, coin.decimals) : '',
                    },
                  })
                }
              />
              <Button
                title="Send from Phantom"
                variant="secondary"
                style={{ flex: 1 }}
                onPress={() => setFrom('phantom')}
              />
            </View>
          </View>
        ) : null}

        <View style={st.field}>
          {selected ? (
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9 }}>
              {picks.includes(selected) ? <Avatar id={avatarOf(selected)} size={26} /> : null}
              {selectedName ? (
                <Text style={{ fontSize: 14.5, color: colors.text }} numberOfLines={1}>
                  {selectedName}
                </Text>
              ) : null}
              <Text style={st.mono}>{shortAddress(selected)}</Text>
            </View>
          ) : (
            <RNTextInput
              value={to}
              onChangeText={(v) => {
                setTo(v.trim())
                setToName(null)
              }}
              onBlur={() => setTouched(true)}
              onSubmitEditing={() => setRecipient(to)}
              placeholder="Address or Circle member"
              placeholderTextColor="#6C6F7C"
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Recipient address"
              style={st.toInput}
            />
          )}
          {selected ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear recipient"
              onPress={() => {
                setTo('')
                setToName(null)
                setTouched(false)
              }}
              style={st.sq}
            >
              <Icon name="close" size={15} color="#B5B8C4" />
            </Pressable>
          ) : (
            <>
              {to ? null : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Paste address"
                  onPress={paste}
                  style={st.pill}
                >
                  <Text style={st.pillText}>Paste</Text>
                </Pressable>
              )}
              <Pressable accessibilityRole="button" accessibilityLabel="Scan a QR code" onPress={scan} style={st.sq}>
                <Icon name="scan" size={17} color="#DFE2EE" />
              </Pressable>
            </>
          )}
        </View>
        {showToProblem ? (
          <Text style={[st.err, toCheck.ok && { color: colors.amber }]}>
            {toCheck.ok ? toCheck.warning : toCheck.error}
          </Text>
        ) : null}

        {picks.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.picks}>
            {picks.map((a) => {
              const on = selected === a
              const n = nameOf(a) ?? shortAddress(a, 3)
              return (
                <Pressable
                  key={a}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`Send to ${n}`}
                  onPress={() => {
                    setTo(a)
                    setToName(nameOf(a))
                    setTouched(true)
                  }}
                  style={st.pick}
                >
                  <View style={[st.pickRing, on && { borderColor: colors.accent }]}>
                    <Avatar id={avatarOf(a)} size={40} />
                  </View>
                  <Text style={[st.pickName, on && { color: '#F0F3FF' }]} numberOfLines={1}>
                    {n}
                  </Text>
                </Pressable>
              )
            })}
          </ScrollView>
        ) : null}

        <View style={st.fee}>
          <Text style={{ fontSize: 13.5, color: colors.muted }}>Network fee</Text>
          <Text style={{ fontSize: 13.5, color: colors.text }}>≈ ${NETWORK_FEE_USD}</Text>
        </View>
        {error ? <Text style={[st.err, { marginTop: 12 }]}>{error}</Text> : null}
      </ScrollView>

      <View style={{ paddingTop: 10, paddingBottom: bottomPad }}>
        <MotionButton
          label={busy ? (from === 'teza8' ? 'Confirm with your fingerprint' : 'Confirm in Phantom') : 'Send'}
          variant="primary"
          height={56}
          radius={17}
          fontSize={16}
          disabled={!canSend}
          onPress={send}
          delayPress={260}
          icon={(t) => <SendGlyph size={24} trigger={t} />}
        />
      </View>
    </View>
  )
}

/** Success: a check draws in, then the amount and who it went to, with a Solscan link. */
function SendDone({
  signature,
  pending,
  text,
  onDone,
}: {
  signature: string
  pending: boolean
  text: string
  onDone: () => void
}) {
  const reduced = useReducedMotion()
  const p = useSharedValue(reduced ? 1 : 0)
  useEffect(() => {
    if (!reduced) p.set(withTiming(1, { duration: 450, easing: Easing.out(Easing.cubic) }))
  }, [reduced, p])
  const check = useAnimatedProps(() => ({ strokeDashoffset: 30 * (1 - p.value) }))
  return (
    <View style={{ alignItems: 'center', gap: 10, paddingTop: 24 }}>
      <View style={st.doneRing}>
        <Svg width={34} height={34} viewBox="0 0 24 24">
          <APath
            animatedProps={check}
            d="M5 12.5l4.5 4.5L19 7.5"
            fill="none"
            stroke={pending ? colors.amber : colors.green}
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="30 30"
          />
        </Svg>
      </View>
      <Text style={{ fontSize: 20, fontFamily: fonts.semibold, color: colors.text }}>
        {pending ? 'Sent' : 'Sent and confirmed'}
      </Text>
      <Text style={{ fontSize: 14, color: colors.muted, textAlign: 'center' }}>{text}</Text>
      {pending ? (
        <Text style={{ fontSize: 13, color: colors.muted, textAlign: 'center' }}>
          It usually confirms within a minute.
        </Text>
      ) : null}
      <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 14 }}>
        <Button
          title="View on Solscan"
          icon="external"
          variant="secondary"
          onPress={() => Linking.openURL(solscanTxUrl(signature))}
        />
        <Button title="Done" onPress={onDone} />
      </View>
    </View>
  )
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  coin: {
    minWidth: 104,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 15,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  coinOn: { borderColor: colors.accent, backgroundColor: '#161A26' },
  from: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 13,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 12,
  },
  fromTab: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 10 },
  fromOn: { backgroundColor: colors.cardAlt },
  fromText: { fontSize: 13, fontFamily: fonts.semibold, color: colors.muted },
  short: {
    marginTop: 12,
    gap: 10,
    padding: 14,
    borderRadius: 15,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.amber,
  },
  coinImg: { width: 26, height: 26, borderRadius: 13 },
  coinFallback: { backgroundColor: colors.cardAlt, alignItems: 'center', justifyContent: 'center' },
  coinSym: { fontSize: 13.5, fontFamily: fonts.semibold, color: colors.text },
  coinBal: { fontSize: 11.5, color: '#7C7F8C', fontVariant: ['tabular-nums'] },
  amountCard: {
    marginTop: 12,
    padding: 16,
    borderRadius: 16,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  big: { fontSize: 38, fontFamily: fonts.bold, letterSpacing: -1.2, color: colors.text },
  bigInput: { flexShrink: 1, minWidth: 40, paddingVertical: 0, paddingHorizontal: 0 },
  unit: { fontSize: 20, fontFamily: fonts.semibold, color: '#7C7F8C', marginLeft: 8 },
  max: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 10, backgroundColor: '#22232A' },
  maxText: { fontSize: 13, fontFamily: fonts.semibold, color: '#DFE2EE' },
  sub: { fontSize: 13.5, color: '#7C7F8C' },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 8,
    backgroundColor: '#1F2027',
  },
  toggleText: { fontSize: 12, fontFamily: fonts.semibold, color: '#B5B8C4' },
  avail: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#22232A',
  },
  err: { fontSize: 12.5, color: colors.red, marginTop: 8, marginLeft: 4 },
  field: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 14,
    paddingRight: 8,
    height: 52,
    borderRadius: 15,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  toInput: { flex: 1, color: colors.text, fontSize: 14.5, fontFamily: fonts.regular, paddingVertical: 0 },
  mono: { fontSize: 12, color: '#7C7F8C', fontFamily: 'monospace' },
  pill: { paddingVertical: 7, paddingHorizontal: 11, borderRadius: 10, backgroundColor: '#22232A' },
  pillText: { fontSize: 12.5, fontFamily: fonts.semibold, color: '#DFE2EE' },
  sq: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#22232A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  picks: { gap: 16, marginTop: 14, paddingHorizontal: 4 },
  pick: { alignItems: 'center', gap: 6, width: 52 },
  pickRing: { padding: 2, borderRadius: 26, borderWidth: 2, borderColor: 'transparent' },
  pickName: { fontSize: 12, color: '#B5B8C4' },
  fee: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 18, paddingHorizontal: 4 },
  doneRing: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(46,189,107,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
})
