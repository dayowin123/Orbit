import * as Clipboard from 'expo-clipboard'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Image, Pressable, Share, StyleSheet, View } from 'react-native'
import Animated, {
  Easing,
  SharedValue,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Path, Rect } from 'react-native-svg'
import genMatrix from 'react-native-qrcode-svg/src/genMatrix'
import { Avatar } from '@/components/avatar'
import { ConnectCard } from '@/components/connect-card'
import { Icon } from '@/components/icon'
import { Sheet } from '@/components/sheet'
import { FocusedTeza8Logo } from '@/components/teza8-logo-animated'
import { Text } from '@/components/ui'
import { colors, fonts } from '@/constants/theme'
import { useCoinMarkets, useWalletAddress } from '@/services/hooks'
import { useProfile } from '@/services/profile'
import { useTeza8Wallet } from '@/services/teza8-wallet'
import { modulesPath, qrRings } from '@/lib/qr-layout'
import { NETWORK_WARNING, RECEIVE_HINT, ReceiveKind, SAME_ADDRESS_NOTE, receiveShareMessage } from '@/lib/receive'

const APath = Animated.createAnimatedComponent(Path)
const QR_PX = 240
const PAPER = '#F0F3FF'
const INK = '#0B0B0E'

type Kind = ReceiveKind
const CHIPS: { kind: Kind; label: string; coinId?: string }[] = [
  { kind: 'SOL', label: 'SOL', coinId: 'solana' },
  { kind: 'USDC', label: 'USDC', coinId: 'usd-coin' },
  { kind: 'ANY', label: 'Any Solana token' },
]
const HINT = RECEIVE_HINT

/**
 * Receive sheet (opens over Home): the wallet address as a QR code with the 8 in the middle (its
 * dots appear from the centre out), the full address, Copy and Share. The QR is always the plain
 * address, which every wallet and exchange can read; the chips only change the line under it.
 */
export default function ReceiveSheet() {
  const me = useWalletAddress()
  const teza8 = useTeza8Wallet()
  const [which, setWhich] = useState<'teza8' | 'phantom'>('teza8')
  const showTeza8 = which === 'teza8' && !!teza8.address
  const address = showTeza8 ? teza8.address! : me
  return (
    <Sheet title="Receive">
      {me && teza8.address ? (
        <View style={rs.toggle} accessibilityRole="tablist">
          {(['teza8', 'phantom'] as const).map((w) => {
            const on = (w === 'teza8') === showTeza8
            return (
              <Pressable
                key={w}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setWhich(w)}
                style={[rs.toggleTab, on && rs.toggleOn]}
              >
                <Text style={[rs.toggleText, on && { color: '#F0F3FF' }]}>
                  {w === 'teza8' ? 'Teza8 Wallet' : 'Phantom'}
                </Text>
              </Pressable>
            )
          })}
        </View>
      ) : null}
      {me && address ? (
        <ReceiveBody key={address} address={address} label={showTeza8 ? 'Teza8 Wallet' : 'Phantom'} />
      ) : (
        <View style={{ paddingTop: 8 }}>
          <ConnectCard />
        </View>
      )}
    </Sheet>
  )
}

function ReceiveBody({ address, label }: { address: string; label: string }) {
  const profile = useProfile()
  const markets = useCoinMarkets(['solana', 'usd-coin'])
  const icons = useMemo(() => new Map((markets.data ?? []).map((m) => [m.id, m.image])), [markets.data])
  const [kind, setKind] = useState<Kind>('SOL')

  return (
    <View style={{ alignItems: 'center' }}>
      <View style={rs.chips}>
        {CHIPS.map((c) => {
          const on = c.kind === kind
          const img = c.coinId ? icons.get(c.coinId) : undefined
          return (
            <Pressable
              key={c.kind}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => setKind(c.kind)}
              style={[rs.chip, on && rs.chipOn]}
            >
              {img ? <Image source={{ uri: img }} style={rs.chipImg} accessibilityIgnoresInvertColors /> : null}
              <Text style={[rs.chipText, on && { color: '#F0F3FF' }]}>{c.label}</Text>
            </Pressable>
          )
        })}
      </View>

      <QrCard value={address} />

      <View style={rs.who}>
        <Avatar id={profile.avatar} size={24} />
        <Text style={{ fontSize: 15, fontFamily: fonts.semibold, color: colors.text }}>
          {profile.name ? `${profile.name} · ${label}` : label}
        </Text>
      </View>
      <Text
        selectable
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.55}
        style={rs.addr}
        accessibilityLabel={`Wallet address ${address}`}
      >
        <Text style={rs.addrStrong}>{address.slice(0, 4)}</Text>
        {address.slice(4, -4)}
        <Text style={rs.addrStrong}>{address.slice(-4)}</Text>
      </Text>
      <Text style={rs.hint}>{HINT[kind]}</Text>
      <Text style={rs.same}>{SAME_ADDRESS_NOTE}</Text>
      <View style={rs.warn} accessibilityRole="text" accessibilityLabel={NETWORK_WARNING}>
        <Icon name="info" size={14} color={colors.amber} />
        <Text style={rs.warnText}>{NETWORK_WARNING}</Text>
      </View>

      <View style={rs.buttons}>
        <CopyButton address={address} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share address"
          onPress={() => Share.share({ message: receiveShareMessage(address) }).catch(() => {})}
          style={({ pressed }) => [rs.btn, rs.btnSecondary, pressed && { opacity: 0.85 }]}
        >
          <Icon name="share" size={18} color="#F0F3FF" />
          <Text style={rs.btnText}>Share</Text>
        </Pressable>
      </View>
    </View>
  )
}

/** Copy: the label slides out and a drawn check with "Copied" slides in, then it goes back. */
function CopyButton({ address }: { address: string }) {
  const reduced = useReducedMotion()
  const [copied, setCopied] = useState(false)
  const swap = useSharedValue(1)
  const draw = useSharedValue(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  const label = useAnimatedStyle(() => ({
    opacity: swap.value,
    transform: [{ translateY: (1 - swap.value) * 6 }],
  }))
  const check = useAnimatedProps(() => ({ strokeDashoffset: 22 * (1 - draw.value) }))
  const press = async () => {
    await Clipboard.setStringAsync(address)
    if (timer.current) clearTimeout(timer.current)
    setCopied(true)
    if (!reduced) {
      swap.set(withSequence(withTiming(0, { duration: 0 }), withTiming(1, { duration: 160 })))
      draw.set(0)
      draw.set(withTiming(1, { duration: 350, easing: Easing.out(Easing.cubic) }))
    } else draw.set(1)
    timer.current = setTimeout(() => setCopied(false), 1800)
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={copied ? 'Address copied' : 'Copy address'}
      onPress={press}
      style={({ pressed }) => [rs.btn, { backgroundColor: colors.accent }, pressed && { opacity: 0.85 }]}
    >
      <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8 }, label]}>
        {copied ? (
          <Svg width={18} height={18} viewBox="0 0 24 24">
            <APath
              animatedProps={check}
              d="M5 12.5l4.5 4.5L19 7.5"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="22 22"
            />
          </Svg>
        ) : (
          <Icon name="copy" size={18} color="#FFFFFF" />
        )}
        <Text style={[rs.btnText, { color: '#FFFFFF' }]}>{copied ? 'Copied' : 'Copy'}</Text>
      </Animated.View>
    </Pressable>
  )
}

/** One ring of modules fading and growing in as the reveal passes its distance from the centre. */
function QrRing({
  d,
  count,
  p,
  cells,
  cell,
}: {
  d: number
  count: number
  p: SharedValue<number>
  cells: [number, number][]
  cell: number
}) {
  const path = useMemo(() => modulesPath(cells, cell), [cells, cell])
  const props = useAnimatedProps(() => {
    const local = Math.max(0, Math.min(1, p.value * (count + 2) - d))
    return { opacity: local }
  })
  if (!cells.length) return null
  return <APath animatedProps={props} d={path} fill={INK} />
}

/** A finder square: rounded dark frame with a blue centre. */
function Finder({ r, c, cell }: { r: number; c: number; cell: number }) {
  const x = c * cell
  const y = r * cell
  return (
    <>
      <Rect
        x={x + cell * 0.5}
        y={y + cell * 0.5}
        width={cell * 6}
        height={cell * 6}
        rx={cell * 1.8}
        fill="none"
        stroke={INK}
        strokeWidth={cell}
      />
      <Rect x={x + cell * 2} y={y + cell * 2} width={cell * 3} height={cell * 3} rx={cell * 0.9} fill={colors.accent} />
    </>
  )
}

function QrCard({ value }: { value: string }) {
  const reduced = useReducedMotion()
  const layout = useMemo(() => {
    try {
      const m = genMatrix(value, 'H')
      const size = m.length
      // leave a hole for the logo tile (about 24% of the width)
      const hole = Math.ceil(size * 0.26) | 1
      return qrRings(m, hole)
    } catch {
      return null
    }
  }, [value])
  const p = useSharedValue(reduced ? 1 : 0)
  useEffect(() => {
    if (reduced) {
      p.set(1)
      return
    }
    p.set(0)
    p.set(withTiming(1, { duration: 900, easing: Easing.out(Easing.quad) }))
  }, [value, reduced, p])
  const finders = useAnimatedStyle(() => ({ opacity: Math.min(1, p.value * 1.6) }))
  if (!layout) return null
  const cell = QR_PX / layout.size
  const n = layout.rings.length
  return (
    <View style={rs.qrCard} accessibilityRole="image" accessibilityLabel="QR code of your wallet address">
      <Svg width={QR_PX} height={QR_PX}>
        {layout.rings.map((cells, d) => (
          <QrRing key={d} d={d} count={n} p={p} cells={cells} cell={cell} />
        ))}
      </Svg>
      <Animated.View style={[StyleSheet.absoluteFill, { margin: 18 }, finders]} pointerEvents="none">
        <Svg width={QR_PX} height={QR_PX}>
          <Finder r={0} c={0} cell={cell} />
          <Finder r={0} c={layout.size - 7} cell={cell} />
          <Finder r={layout.size - 7} c={0} cell={cell} />
        </Svg>
      </Animated.View>
      <View style={rs.qrLogo} pointerEvents="none">
        <FocusedTeza8Logo size={50} variant="idle" background={false} loopMs={2600} />
      </View>
    </View>
  )
}

const rs = StyleSheet.create({
  toggle: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 13,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
  },
  toggleTab: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 10 },
  toggleOn: { backgroundColor: colors.cardAlt },
  toggleText: { fontSize: 13, fontFamily: fonts.semibold, color: colors.muted },
  chips: { flexDirection: 'row', gap: 8, justifyContent: 'center', flexWrap: 'wrap' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 11,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipOn: { borderColor: colors.accent, backgroundColor: '#161A26' },
  chipImg: { width: 18, height: 18, borderRadius: 9 },
  chipText: { fontSize: 13, fontFamily: fonts.semibold, color: '#B5B8C4' },
  qrCard: {
    marginTop: 18,
    width: QR_PX + 36,
    height: QR_PX + 36,
    padding: 18,
    borderRadius: 24,
    backgroundColor: PAPER,
  },
  qrLogo: {
    position: 'absolute',
    left: (QR_PX + 36) / 2 - 29,
    top: (QR_PX + 36) / 2 - 29,
    width: 58,
    height: 58,
    borderRadius: 16,
    backgroundColor: INK,
    borderWidth: 4,
    borderColor: PAPER,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  who: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  addr: {
    marginTop: 10,
    alignSelf: 'stretch',
    textAlign: 'center',
    fontFamily: 'monospace',
    fontSize: 13,
    lineHeight: 22,
    color: '#B5B8C4',
    letterSpacing: 0.3,
  },
  addrStrong: { color: '#F0F3FF', fontFamily: 'monospace' },
  hint: { marginTop: 8, fontSize: 12.5, color: colors.faint, textAlign: 'center' },
  same: { marginTop: 2, fontSize: 12.5, color: colors.muted, textAlign: 'center' },
  warn: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(224,163,59,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(224,163,59,0.35)',
    maxWidth: '100%',
  },
  warnText: { flexShrink: 1, fontSize: 12, lineHeight: 16, color: colors.amber },
  buttons: { flexDirection: 'row', gap: 10, alignSelf: 'stretch', marginTop: 20 },
  btn: {
    flex: 1,
    height: 54,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnSecondary: { backgroundColor: '#20212A', borderWidth: 1, borderColor: '#2C2D36' },
  btnText: { fontSize: 15, fontFamily: fonts.semibold, color: '#F0F3FF' },
})
