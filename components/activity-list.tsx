import { useEffect, useMemo } from 'react'
import { Linking, Modal, Pressable, StyleSheet, View } from 'react-native'
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { colors, fonts, space } from '@/constants/theme'
import { ActivityItem, activityTime, activityTitle, short } from '@/lib/activity'
import { solscanTxUrl } from '@/lib/send'
import { formatUsd, usdPrice } from '@/lib/pricing'
import { useCircleMeta, useCircles, useLabels, useMarket, useWalletAddress } from '@/services/hooks'
import { useTeza8Wallet } from '@/services/teza8-wallet'
import { Icon, IconName } from './icon'
import { Button, Text } from './ui'

/** Names for addresses: your two wallets, saved labels, then Circle member names. */
export function useAddressNames() {
  const { labels } = useLabels()
  const { meta } = useCircleMeta()
  const { circles } = useCircles()
  const phantom = useWalletAddress()
  const { address: teza8 } = useTeza8Wallet()
  return useMemo(() => {
    const circleName = new Map(circles.map((c) => [c.id, c.name]))
    return {
      nameOf: (a: string): string | null => {
        if (a === teza8) return 'Teza8 Wallet'
        if (a === phantom) return 'Phantom'
        if (labels[a]) return labels[a]
        for (const m of Object.values(meta)) if (m.profiles[a]?.name) return m.profiles[a].name
        return null
      },
      circleName: (id: string | null) => (id ? (circleName.get(id) ?? null) : null),
    }
  }, [labels, meta, circles, phantom, teza8])
}

const ICON: Record<ActivityItem['kind'], IconName> = {
  sent: 'send',
  received: 'send',
  circle: 'circles',
  stake: 'activity',
  payout: 'activity',
  topup: 'swap',
  moved: 'swap',
  other: 'info',
}

/** USD value of a row at today's CoinGecko price (null when the coin has no price). */
export function useUsdOf() {
  const market = useMarket()
  return (i: ActivityItem) => {
    if (!market.data || !i.coinId) return null
    const p = usdPrice(market.data, i.coinId)
    return p === null ? null : i.amount * p
  }
}

const fmtAmount = (n: number) =>
  n >= 1000 ? n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : Number(n.toPrecision(6)).toString()

export function ActivityRow({ item, onPress, first }: { item: ActivityItem; onPress: () => void; first?: boolean }) {
  const { nameOf, circleName } = useAddressNames()
  const usdOf = useUsdOf()
  const usd = usdOf(item)
  const inbound = item.direction === 'in'
  const title = activityTitle(item, nameOf)
  const sub = [
    activityTime(item.time),
    item.kind === 'circle' ? circleName(item.circleId) : item.wallet === 'teza8' ? 'Teza8 Wallet' : 'Phantom',
    item.status === 'failed' ? 'Failed' : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const sign = item.direction === 'out' ? '−' : item.direction === 'in' ? '+' : ''
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${sign}${fmtAmount(item.amount)} ${item.symbol}. ${sub}`}
      onPress={onPress}
      style={({ pressed }) => [st.row, !first && st.divider, pressed && { opacity: 0.8 }]}
    >
      <View style={[st.icon, { backgroundColor: inbound ? 'rgba(46,189,107,0.12)' : colors.cardAlt }]}>
        <View style={{ transform: [{ rotate: item.kind === 'received' ? '180deg' : '0deg' }] }}>
          <Icon name={ICON[item.kind]} size={16} color={inbound ? colors.green : colors.text} />
        </View>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={st.title} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[st.sub, item.status === 'failed' && { color: colors.red }]} numberOfLines={1}>
          {sub}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={[st.amount, inbound && { color: colors.green }]}>
          {sign}
          {fmtAmount(item.amount)} {item.symbol}
        </Text>
        <Text style={st.sub}>{usd !== null ? formatUsd(usd) : ' '}</Text>
      </View>
    </Pressable>
  )
}

/** Grey placeholder rows that breathe while the first page loads. */
export function ActivitySkeleton({ rows = 4 }: { rows?: number }) {
  const reduced = useReducedMotion()
  const p = useSharedValue(0.5)
  useEffect(() => {
    if (!reduced) p.set(withRepeat(withTiming(1, { duration: 900 }), -1, true))
  }, [reduced, p])
  const style = useAnimatedStyle(() => ({ opacity: p.value }))
  return (
    <Animated.View style={style}>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={[st.row, i > 0 && st.divider]}>
          <View style={[st.icon, { backgroundColor: colors.cardAlt }]} />
          <View style={{ flex: 1, gap: 6 }}>
            <View style={[st.bar, { width: '55%' }]} />
            <View style={[st.bar, { width: '35%', height: 8 }]} />
          </View>
          <View style={[st.bar, { width: 64 }]} />
        </View>
      ))}
    </Animated.View>
  )
}

/** Detail sheet for one transaction, with the Solscan link. */
export function ActivityDetail({ item, onClose }: { item: ActivityItem | null; onClose: () => void }) {
  const { nameOf, circleName } = useAddressNames()
  const usdOf = useUsdOf()
  if (!item) return null
  const usd = usdOf(item)
  const rows: [string, string][] = [
    ['Status', item.status === 'failed' ? 'Failed' : 'Confirmed'],
    ['When', item.time ? new Date(item.time * 1000).toLocaleString() : 'Pending'],
    ['Wallet', item.wallet === 'teza8' ? 'Teza8 Wallet' : 'Phantom'],
  ]
  if (item.counterpart)
    rows.push([item.direction === 'in' ? 'From' : 'To', nameOf(item.counterpart) ?? short(item.counterpart)])
  if (item.circleId) rows.push(['Circle', circleName(item.circleId) ?? item.circleId])
  if (item.feeSol > 0) rows.push(['Network fee', `${item.feeSol} SOL`])
  rows.push(['Transaction', short(item.signature)])
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={st.scrim} onPress={onClose} accessibilityLabel="Close">
        <Pressable style={st.sheet} onPress={() => {}}>
          <Text style={st.sheetTitle}>{activityTitle(item, nameOf)}</Text>
          <Text style={st.big}>
            {item.direction === 'out' ? '−' : item.direction === 'in' ? '+' : ''}
            {fmtAmount(item.amount)} {item.symbol}
          </Text>
          {usd !== null ? <Text style={st.sub}>{formatUsd(usd)} at today’s CoinGecko price</Text> : null}
          <View style={{ marginTop: space.md }}>
            {rows.map(([k, v], i) => (
              <View key={k} style={[st.kv, i > 0 && st.divider]}>
                <Text style={st.sub}>{k}</Text>
                <Text style={st.value} numberOfLines={1}>
                  {v}
                </Text>
              </View>
            ))}
          </View>
          <View style={{ gap: 10, marginTop: space.lg }}>
            <Button
              title="View on Solscan"
              icon="external"
              variant="secondary"
              onPress={() => Linking.openURL(solscanTxUrl(item.signature))}
            />
            <Button title="Close" onPress={onClose} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 14.5, fontFamily: fonts.semibold, color: colors.text },
  sub: { fontSize: 12.5, color: colors.muted },
  amount: { fontSize: 14, fontFamily: fonts.semibold, color: colors.text, fontVariant: ['tabular-nums'] },
  bar: { height: 11, borderRadius: 6, backgroundColor: colors.cardAlt },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: space.lg,
    paddingBottom: space.xl,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  sheetTitle: { fontSize: 15, fontFamily: fonts.semibold, color: colors.muted },
  big: { fontSize: 30, fontFamily: fonts.bold, color: colors.text, marginTop: 4, fontVariant: ['tabular-nums'] },
  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 10 },
  value: { fontSize: 13.5, color: colors.text, flexShrink: 1, textAlign: 'right' },
})
