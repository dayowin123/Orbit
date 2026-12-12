import { useState } from 'react'
import { FlatList, RefreshControl, View } from 'react-native'
import { ActivityDetail, ActivityRow, ActivitySkeleton } from '@/components/activity-list'
import { Button, Chip, ErrorText, Muted, Row } from '@/components/ui'
import { colors, space } from '@/constants/theme'
import { ActivityFilter, ActivityItem, filterActivity } from '@/lib/activity'
import { useActivity } from '@/services/activity'
import { useWalletAddress } from '@/services/hooks'
import { useTeza8Wallet } from '@/services/teza8-wallet'

const FILTERS: { id: ActivityFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'sent', label: 'Sent' },
  { id: 'received', label: 'Received' },
  { id: 'circles', label: 'Circles' },
]

/**
 * Every transaction of the Teza8 Wallet and the Phantom wallet, newest first, read from Solana:
 * sends, receives, Circle payments, prediction stakes and top-ups. Tap a row for details.
 */
export default function ActivityScreen() {
  const phantom = useWalletAddress()
  const { address: teza8 } = useTeza8Wallet()
  const a = useActivity(teza8, phantom)
  const [filter, setFilter] = useState<ActivityFilter>('all')
  const [open, setOpen] = useState<ActivityItem | null>(null)
  const items = filterActivity(a.items, filter)

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={items}
        keyExtractor={(i) => `${i.signature}|${i.wallet}`}
        contentContainerStyle={{ padding: space.lg, paddingBottom: 48 }}
        refreshControl={<RefreshControl tintColor={colors.text} refreshing={a.refreshing} onRefresh={a.refresh} />}
        ListHeaderComponent={
          <View style={{ gap: space.sm, marginBottom: space.md }}>
            <Row style={{ justifyContent: 'flex-start', gap: space.xs }}>
              {FILTERS.map((f) => (
                <Chip key={f.id} label={f.label} active={filter === f.id} onPress={() => setFilter(f.id)} />
              ))}
            </Row>
            {a.error ? <ErrorText error={a.error} /> : a.fromCache ? <Muted>Showing saved activity…</Muted> : null}
          </View>
        }
        renderItem={({ item, index }) => <ActivityRow item={item} first={index === 0} onPress={() => setOpen(item)} />}
        ListEmptyComponent={
          a.loading ? (
            <ActivitySkeleton rows={6} />
          ) : (
            <Muted style={{ textAlign: 'center', marginTop: space.xl }}>
              {!phantom && !teza8 ? 'Connect Phantom to see your activity.' : 'No transactions yet.'}
            </Muted>
          )
        }
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (a.hasMore && !a.loadingMore) a.loadMore()
        }}
        ListFooterComponent={
          a.hasMore ? (
            <Button
              title={a.loadingMore ? 'Loading…' : 'Load more'}
              variant="secondary"
              loading={a.loadingMore}
              onPress={() => a.loadMore()}
              style={{ marginTop: space.md }}
            />
          ) : undefined
        }
      />
      <ActivityDetail item={open} onClose={() => setOpen(null)} />
    </View>
  )
}
