import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, Pressable, StyleSheet, View } from 'react-native'
import { colors, fonts } from '@/constants/theme'
import { shortAddress } from '@/lib/address'
import { friendlyError } from '@/lib/net-errors'
import { formatUsd } from '@/lib/pricing'
import { useActivity } from '@/services/activity'
import { useWalletAddress } from '@/services/hooks'
import { AuthCancelled, moveAllToPhantom, useTeza8Portfolio, useTeza8Wallet } from '@/services/teza8-wallet'
import { ActivityDetail, ActivityRow, ActivitySkeleton } from './activity-list'
import { Icon, IconName } from './icon'
import { Text } from './ui'
import type { ActivityItem } from '@/lib/activity'

function Row({
  icon,
  title,
  sub,
  onPress,
  tint = colors.text,
  busy,
}: {
  icon: IconName
  title: string
  sub?: string
  onPress: () => void
  tint?: string
  busy?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => [st.row, pressed && { opacity: 0.8 }]}
    >
      <View style={st.rowIcon}>
        <Icon name={icon} size={16} color={tint} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[st.rowTitle, { color: tint }]}>{busy ? 'Working…' : title}</Text>
        {sub ? <Text style={st.sub}>{sub}</Text> : null}
      </View>
      <Icon name="chevronRight" size={14} color="#5D6070" />
    </Pressable>
  )
}

/** Profile: the Teza8 Wallet (balance, address, backup, export words, move all back to Phantom). */
export function Teza8WalletSection() {
  const router = useRouter()
  const qc = useQueryClient()
  const phantom = useWalletAddress()
  const w = useTeza8Wallet()
  const p = useTeza8Portfolio()
  const [moving, setMoving] = useState(false)
  if (!w.address || !phantom) return null

  const moveAll = () =>
    Alert.alert(
      'Move everything to Phantom?',
      `All SOL and supported tokens in your Teza8 Wallet go to Phantom (${shortAddress(phantom)}). You confirm with your fingerprint.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Move all',
          onPress: async () => {
            setMoving(true)
            try {
              await moveAllToPhantom(phantom)
              qc.invalidateQueries({ queryKey: ['portfolio'] })
              qc.invalidateQueries({ queryKey: ['activity'] })
              Alert.alert('Moved to Phantom', 'Your Teza8 Wallet balance is on its way to Phantom.')
            } catch (e) {
              if (!(e instanceof AuthCancelled)) Alert.alert('Not moved', friendlyError(e))
            } finally {
              setMoving(false)
            }
          },
        },
      ],
    )

  return (
    <View style={st.card}>
      <View style={st.head}>
        <View>
          <Text style={st.title}>Teza8 Wallet</Text>
          <Text style={st.sub}>{shortAddress(w.address)} · on this phone</Text>
        </View>
        <Text style={st.value}>{p.data ? formatUsd(p.data.totalUsd) : '…'}</Text>
      </View>
      {!w.backedUp ? (
        <Row
          icon="shield"
          title="Back up your wallet"
          sub="Write down your 12 words"
          tint={colors.amber}
          onPress={() => router.push('/wallet-backup')}
        />
      ) : null}
      <Row icon="plus" title="Top up from Phantom" onPress={() => router.push('/topup')} />
      <Row
        icon="shield"
        title="Export backup words"
        sub="Needs your fingerprint"
        onPress={() => router.push('/wallet-backup')}
      />
      <Row icon="swap" title="Move all back to Phantom" onPress={moveAll} busy={moving} />
    </View>
  )
}

/** Profile: the latest transactions of both wallets, with See all. */
export function ActivitySection() {
  const router = useRouter()
  const phantom = useWalletAddress()
  const { address } = useTeza8Wallet()
  const a = useActivity(address, phantom)
  const [open, setOpen] = useState<ActivityItem | null>(null)
  if (!phantom && !address) return null
  const top = a.items.slice(0, 5)
  return (
    <View style={st.card}>
      <View style={st.head}>
        <Text style={st.title}>Activity</Text>
        <Pressable accessibilityRole="button" onPress={() => router.push('/activity')} hitSlop={8}>
          <Text style={{ fontSize: 13, color: colors.accent, fontFamily: fonts.medium }}>See all</Text>
        </Pressable>
      </View>
      {a.loading ? (
        <ActivitySkeleton rows={3} />
      ) : top.length ? (
        top.map((it, i) => (
          <ActivityRow key={`${it.signature}|${it.wallet}`} item={it} first={i === 0} onPress={() => setOpen(it)} />
        ))
      ) : (
        <Text style={st.sub}>
          {a.error ? 'Can’t reach the Solana network right now. Retrying…' : 'No transactions yet.'}
        </Text>
      )}
      <ActivityDetail item={open} onClose={() => setOpen(null)} />
    </View>
  )
}

const st = StyleSheet.create({
  card: {
    marginTop: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  title: { fontSize: 15, fontFamily: fonts.semibold, color: colors.text },
  value: { fontSize: 17, fontFamily: fonts.bold, color: colors.text, fontVariant: ['tabular-nums'] },
  sub: { fontSize: 12.5, color: '#7C7F8C' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  rowIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardAlt,
  },
  rowTitle: { fontSize: 14, fontFamily: fonts.medium },
})
