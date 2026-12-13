import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { Muted, Text } from '@/components/ui'
import { colors, radius, space } from '@/constants/theme'
import { BRAND } from '@/lib/brand'
import { Circle } from '@/lib/circle/types'
import { clockTime, durationLabel, ENTRY_MARGIN_S, entryOpen, PRED_ASSETS, PredRound, timeLeft } from '@/lib/predict'
import { useOpenPredictions } from '@/services/predict'

function useNowS() {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000)
    return () => clearInterval(t)
  }, [])
  return now
}

/**
 * "BTC prediction open in Family: join before 2:35 PM". Shown on Home and on a Circle while one of
 * the user's Circles has a round taking entries that the user has not joined. Tapping opens the round.
 * `circleId` limits it to one Circle (the Circle screen), `onOpen` replaces navigation there.
 */
export function PredictionBanner({
  circles,
  me,
  circleId,
  onOpen,
}: {
  circles: Circle[]
  me: string | null
  circleId?: string
  onOpen?: (r: PredRound) => void
}) {
  const router = useRouter()
  const now = useNowS()
  const mine = circles.filter((c) => (!me || c.members.includes(me)) && (!circleId || c.id === circleId))
  const open = useOpenPredictions(
    mine.map((c) => c.id),
    !!me,
  )
  const round = (open.data ?? []).find((r) => entryOpen(r.lock, now) && !(me && r.entries.some((e) => e.player === me)))
  if (!round) return null
  const circle = mine.find((c) => c.id === round.circleId)
  const asset = PRED_ASSETS[round.asset]?.label ?? round.asset.toUpperCase()
  const go = () =>
    onOpen ? onOpen(round) : router.push(`/circle/${round.circleId}?tab=predict&round=${round.id}` as never)
  return (
    <Animated.View entering={FadeInDown.duration(320)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${asset} prediction open in ${circle?.name ?? 'your Circle'}. Join`}
        onPress={go}
        style={({ pressed }) => [s.wrap, pressed && { opacity: 0.85 }]}
      >
        <View style={s.dot} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.title} numberOfLines={1}>
            {asset} prediction open{circle && !circleId ? ` in ${circle.name}` : ''}
          </Text>
          <Muted numberOfLines={1}>
            {durationLabel(round)} · {round.entries.length} in · join before {clockTime(round.lock - ENTRY_MARGIN_S)} (
            {timeLeft(round.lock - ENTRY_MARGIN_S, now)})
          </Muted>
        </View>
        <View style={s.btn}>
          <Text style={s.btnText}>Join</Text>
        </View>
      </Pressable>
    </Animated.View>
  )
}

const s = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: BRAND.violet,
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: BRAND.green },
  title: { fontSize: 14, fontWeight: '600' },
  btn: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 10, backgroundColor: BRAND.violet },
  btnText: { fontSize: 12.5, fontWeight: '600', color: colors.onAccent },
})
