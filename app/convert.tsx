import { useKeyboardInset } from '@/services/keyboard'
import { useLocalSearchParams } from 'expo-router'
import { useMemo, useState } from 'react'
import { FlatList, Image, Modal, Pressable, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { TopGlow } from '@/components/top-glow'
import {
  Attribution,
  Body,
  Card,
  Display,
  Divider,
  Field,
  H2,
  IconButton,
  Label,
  Muted,
  Num,
  Row,
  Screen,
  Segmented,
  styles,
  Text,
  TextInput,
} from '@/components/ui'
import { Icon } from '@/components/icon'
import { colors, radius, space, type } from '@/constants/theme'
import { useConvertPrices, useSupportedCurrencies } from '@/services/hooks'
import { useCoinSearch } from '@/services/discover'
import {
  convert,
  ConvertSide,
  formatConverted,
  parseAmount,
  POPULAR_CURRENCIES,
  rate,
  sideKey,
  sideLabel,
} from '@/lib/convert'

const POPULAR_COINS: ConvertSide[] = [
  { kind: 'coin', id: 'bitcoin', symbol: 'btc', name: 'Bitcoin' },
  { kind: 'coin', id: 'ethereum', symbol: 'eth', name: 'Ethereum' },
  { kind: 'coin', id: 'solana', symbol: 'sol', name: 'Solana' },
  { kind: 'coin', id: 'usd-coin', symbol: 'usdc', name: 'USD Coin' },
  { kind: 'coin', id: 'tether', symbol: 'usdt', name: 'Tether' },
  { kind: 'coin', id: 'seeker', symbol: 'skr', name: 'Seeker' },
  { kind: 'coin', id: 'jupiter-exchange-solana', symbol: 'jup', name: 'Jupiter' },
  { kind: 'coin', id: 'bonk', symbol: 'bonk', name: 'Bonk' },
]

/** Display names for common CoinGecko vs_currencies; others show their code. */
const CURRENCY_NAMES: Record<string, string> = {
  usd: 'US Dollar',
  eur: 'Euro',
  gbp: 'British Pound',
  jpy: 'Japanese Yen',
  cad: 'Canadian Dollar',
  aud: 'Australian Dollar',
  chf: 'Swiss Franc',
  inr: 'Indian Rupee',
  brl: 'Brazilian Real',
  krw: 'South Korean Won',
  cny: 'Chinese Yuan',
  hkd: 'Hong Kong Dollar',
  sgd: 'Singapore Dollar',
  mxn: 'Mexican Peso',
  zar: 'South African Rand',
  aed: 'UAE Dirham',
  try: 'Turkish Lira',
  btc: 'Bitcoin',
  eth: 'Ether',
  sats: 'Satoshis',
  xau: 'Gold (oz)',
  xag: 'Silver (oz)',
}

const sideName = (s: ConvertSide) => (s.kind === 'coin' ? s.name : (CURRENCY_NAMES[s.code] ?? s.code.toUpperCase()))

function SidePicker({
  visible,
  onClose,
  onPick,
}: {
  visible: boolean
  onClose: () => void
  onPick: (s: ConvertSide) => void
}) {
  const [tab, setTab] = useState<'coins' | 'currencies'>('coins')
  const [q, setQ] = useState('')
  const search = useCoinSearch(tab === 'coins' ? q : '')
  const vs = useSupportedCurrencies()
  const items: ConvertSide[] = useMemo(() => {
    const query = q.trim().toLowerCase()
    if (tab === 'coins') {
      if (query.length >= 2 && search.data)
        return search.data.map((c) => ({ kind: 'coin' as const, id: c.id, symbol: c.symbol, name: c.name }))
      return POPULAR_COINS
    }
    const all = vs.data ?? POPULAR_CURRENCIES
    const ordered = [
      ...POPULAR_CURRENCIES.filter((c) => all.includes(c)),
      ...all.filter((c) => !POPULAR_CURRENCIES.includes(c)).sort(),
    ]
    return ordered
      .filter((c) => !query || c.includes(query) || (CURRENCY_NAMES[c] ?? '').toLowerCase().includes(query))
      .map((code) => ({ kind: 'fiat' as const, code }))
  }, [tab, q, search.data, vs.data])
  const keyboard = useKeyboardInset()
  const thumbs = new Map((search.data ?? []).map((c) => [c.id, c.thumb]))

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.screen}>
        <TopGlow />
        <View style={[styles.body, { flex: 1 }]}>
          <Row>
            <H2>Choose</H2>
            <IconButton name="close" label="Close" onPress={onClose} />
          </Row>
          <Segmented
            options={[
              { value: 'coins', label: 'Coins' },
              { value: 'currencies', label: 'Currencies' },
            ]}
            value={tab}
            onChange={(t) => {
              setTab(t)
              setQ('')
            }}
          />
          <Field
            value={q}
            onChangeText={setQ}
            placeholder={tab === 'coins' ? 'Search any CoinGecko coin' : 'Search currency (eur, jpy…)'}
            autoCapitalize="none"
            autoCorrect={false}
            left={<Icon name="search" size={18} color={colors.muted} />}
          />
          {tab === 'coins' && q.trim().length < 2 ? <Label>Popular</Label> : null}
          <FlatList
            data={items}
            keyExtractor={sideKey}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: keyboard + 24 }}
            ItemSeparatorComponent={Divider}
            renderItem={({ item }) => (
              <Pressable
                onPress={() => {
                  onPick(item)
                  setQ('')
                }}
                style={({ pressed }) => ({ paddingVertical: 12, opacity: pressed ? 0.7 : 1 })}
              >
                <Row style={{ justifyContent: 'flex-start', gap: space.md }}>
                  {item.kind === 'coin' && thumbs.get(item.id) ? (
                    <Image source={{ uri: thumbs.get(item.id) }} style={{ width: 24, height: 24, borderRadius: 12 }} />
                  ) : (
                    <View style={badge}>
                      <Text style={{ fontSize: 10, fontWeight: '600', color: colors.muted }}>
                        {sideLabel(item).slice(0, 4)}
                      </Text>
                    </View>
                  )}
                  <Body style={{ fontWeight: '600' }}>{sideLabel(item)}</Body>
                  <Muted style={{ flex: 1 }} numberOfLines={1}>
                    {sideName(item)}
                  </Muted>
                </Row>
              </Pressable>
            )}
            ListEmptyComponent={<Muted>{search.isLoading || vs.isLoading ? 'Loading…' : 'Nothing found.'}</Muted>}
          />
        </View>
      </SafeAreaView>
    </Modal>
  )
}

const badge = {
  width: 24,
  height: 24,
  borderRadius: 12,
  backgroundColor: colors.cardAlt,
  alignItems: 'center',
  justifyContent: 'center',
} as const

function SideButton({ side, onPress }: { side: ConvertSide; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Change ${sideName(side)}`}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: radius.pill,
        backgroundColor: colors.cardAlt,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Text style={{ fontWeight: '600' }}>{sideLabel(side)}</Text>
      <Icon name="chevronDown" size={16} color={colors.muted} />
    </Pressable>
  )
}

/**
 * Converter: any CoinGecko coin to any coin or currency CoinGecko quotes (USD by default),
 * from one /simple/price call through the proxy, refreshed every 60 s.
 */
export default function ConvertScreen() {
  const p = useLocalSearchParams<{ from?: string; fromSymbol?: string; fromName?: string }>()
  const [from, setFrom] = useState<ConvertSide>(() =>
    p.from
      ? { kind: 'coin', id: p.from, symbol: p.fromSymbol ?? p.from, name: p.fromName ?? p.from }
      : POPULAR_COINS[3],
  )
  const [to, setTo] = useState<ConvertSide>({ kind: 'fiat', code: 'usd' })
  const [text, setText] = useState('1')
  const [picking, setPicking] = useState<'from' | 'to' | null>(null)
  const prices = useConvertPrices(from, to)
  const amount = parseAmount(text)
  const table = prices.data ?? {}
  const result = amount === null ? null : convert(amount, from, to, table)
  const unit = rate(from, to, table)
  const updated = Object.values(table)
    .map((r) => r?.last_updated_at)
    .filter((x): x is number => typeof x === 'number')
    .sort((a, b) => b - a)[0]

  return (
    <Screen>
      <Card style={{ gap: space.md }}>
        <Row>
          <Label>From</Label>
          <SideButton side={from} onPress={() => setPicking('from')} />
        </Row>
        <TextInput
          value={text}
          onChangeText={setText}
          keyboardType="decimal-pad"
          placeholder="0"
          accessibilityLabel="Amount"
          style={[type.display, { color: colors.text, padding: 0, fontVariant: ['tabular-nums'] }]}
        />
        <Muted>{sideName(from)}</Muted>
      </Card>

      <View style={{ alignItems: 'center', marginVertical: -space.lg - 4, zIndex: 1 }}>
        <IconButton
          name="swap"
          label="Swap"
          size={44}
          onPress={() => {
            setFrom(to)
            setTo(from)
            if (result !== null) setText(formatConverted(result).replace(/,/g, ''))
          }}
        />
      </View>

      <Card style={{ gap: space.md }}>
        <Row>
          <Label>To</Label>
          <SideButton side={to} onPress={() => setPicking('to')} />
        </Row>
        <Display
          numberOfLines={1}
          style={{ fontSize: result !== null && formatConverted(result).length > 14 ? 26 : 34 }}
        >
          {prices.isLoading ? '…' : formatConverted(result)}
        </Display>
        <Muted>{sideName(to)}</Muted>
      </Card>

      <Card style={{ gap: space.xs }}>
        <Row>
          <Muted>Rate</Muted>
          <Num>{unit !== null ? `1 ${sideLabel(from)} = ${formatConverted(unit)} ${sideLabel(to)}` : '—'}</Num>
        </Row>
        <Row>
          <Muted>Last updated</Muted>
          <Num>
            {updated
              ? new Date(updated * 1000).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
              : prices.isFetching
                ? 'Loading…'
                : '—'}
          </Num>
        </Row>
        {prices.error ? (
          <Muted style={{ color: colors.red }}>Prices are unavailable right now. Try again shortly.</Muted>
        ) : null}
        {!prices.isLoading && unit === null && !prices.error ? (
          <Muted>CoinGecko has no price for this pair.</Muted>
        ) : null}
        <Muted style={{ fontSize: 11 }}>Live price, refreshed every minute.</Muted>
      </Card>
      <Attribution />

      <SidePicker
        visible={picking !== null}
        onClose={() => setPicking(null)}
        onPick={(s) => {
          if (picking === 'from') setFrom(s)
          else setTo(s)
          setPicking(null)
        }}
      />
    </Screen>
  )
}
