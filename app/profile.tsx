import * as Clipboard from 'expo-clipboard'
import { useFocusEffect, useIsFocused, useRouter } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, TextInput as RNTextInput, View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  SharedValue,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { SafeAreaView } from 'react-native-safe-area-context'
import Svg, { Circle, Line, Path, Polyline } from 'react-native-svg'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { Avatar } from '@/components/avatar'
import { ConnectCard } from '@/components/connect-card'
import { ActivitySection, Teza8WalletSection } from '@/components/profile-wallet'
import { Icon } from '@/components/icon'
import { LiveSparkline } from '@/components/live-chart'
import { DrawIn, useEntrance } from '@/components/motion'
import { TopGlow } from '@/components/top-glow'
import { Text } from '@/components/ui'
import { colors, fonts } from '@/constants/theme'
import { useCircleMeta, useCircles, useCoinMarkets, usePortfolio } from '@/services/hooks'
import { useProfile } from '@/services/profile'
import { resetWalletConnection } from '@/services/wallet'
import { PricedHolding } from '@/services/portfolio'
import { shortAddress } from '@/lib/address'
import { allocation, sharePct, STABLE_COIN_IDS } from '@/lib/allocation'
import { ALL_AVATARS, avatarForAddress } from '@/lib/avatars'
import { portfolioLine } from '@/lib/portfolio-chart'
import { formatTokenAmount, formatUsd } from '@/lib/pricing'
import { MAX_NAME_LENGTH } from '@/lib/settings'
import { sparkline } from '@/lib/sparkline'

const ACircle = Animated.createAnimatedComponent(Circle)
const APath = Animated.createAnimatedComponent(Path)
const WM = { top: { cx: 95, cy: 66, r: 46 }, bottom: { cx: 95, cy: 166, r: 54 } }
const WM_LEN = [2 * Math.PI * WM.top.r, 2 * Math.PI * WM.bottom.r]

/**
 * Profile as a Teza8 pass: identity card (picture, name, address, wallet value and 7-day line),
 * holdings with an allocation bar, Circles joined, and Disconnect. Works without a wallet too.
 */
export default function ProfileScreen() {
  const router = useRouter()
  const profile = useProfile()
  const portfolio = usePortfolio()
  const { circles } = useCircles()
  const { meta } = useCircleMeta()
  const { disconnect } = useMobileWallet()
  const [picker, setPicker] = useState(false)
  const me = profile.address

  const joined = useMemo(() => (me ? circles.filter((c) => c.members.includes(me)) : []), [circles, me])
  const faces = useMemo(() => {
    const out: number[] = []
    const seen = new Set<string>()
    for (const c of [...joined].reverse())
      for (const a of c.members) {
        if (a === me || seen.has(a) || out.length >= 3) continue
        seen.add(a)
        const p = meta[c.id]?.profiles[a]
        out.push(p && p.avatar !== null && p.avatar !== undefined ? p.avatar : avatarForAddress(a))
      }
    return out
  }, [joined, me, meta])

  const holdings = useMemo(
    () => [...(portfolio.data?.holdings ?? [])].sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0)),
    [portfolio.data],
  )
  const markets = useCoinMarkets(holdings.filter((h) => h.amount > 0).map((h) => h.coinId ?? ''))
  const byId = useMemo(() => new Map((markets.data ?? []).map((m) => [m.id, m])), [markets.data])
  const line = useMemo(() => {
    const sparks: Record<string, number[] | undefined> = {}
    for (const m of markets.data ?? []) sparks[m.id] = m.sparkline_in_7d?.price
    return portfolioLine(holdings, sparks, '7d')
  }, [holdings, markets.data])

  const holdIn = useEntrance(280, 620)
  const circIn = useEntrance(400, 620)
  const discIn = useEntrance(500, 620)
  const rise = (p: SharedValue<number>) => {
    'worklet'
    return { opacity: p.value, transform: [{ translateY: (1 - p.value) * 16 }] }
  }
  const holdStyle = useAnimatedStyle(() => rise(holdIn))
  const circStyle = useAnimatedStyle(() => rise(circIn))
  const discStyle = useAnimatedStyle(() => rise(discIn))

  return (
    <SafeAreaView style={ps.screen} edges={['top', 'bottom']}>
      <TopGlow />
      <View style={ps.top}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={6}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          style={({ pressed }) => [ps.iconBtn, pressed && { opacity: 0.75 }]}
        >
          <Icon name="chevronLeft" size={18} color="#E6E8F0" />
        </Pressable>
        <Text style={ps.topTitle} accessibilityRole="header">
          Profile
        </Text>
      </View>
      <ScrollView contentContainerStyle={ps.body} showsVerticalScrollIndicator={false}>
        <IdentityCard
          address={me}
          name={profile.name}
          avatar={profile.avatar}
          onSaveName={profile.setName}
          onEditAvatar={() => setPicker(true)}
          total={portfolio.data?.totalUsd ?? null}
          loading={portfolio.isLoading}
          change24h={portfolio.data && portfolio.data.totalUsd > 0 ? portfolio.data.change24hPct : null}
          line={line}
        />

        {!me ? (
          <View style={{ marginTop: 12 }}>
            <ConnectCard />
          </View>
        ) : (
          <Animated.View style={holdStyle}>
            <HoldingsCard
              holdings={holdings}
              icons={byId}
              loading={portfolio.isLoading}
              failed={!!portfolio.error}
              onOpen={(id) => router.push(`/coin/${id}`)}
            />
          </Animated.View>
        )}

        {me ? (
          <Animated.View style={holdStyle}>
            <Teza8WalletSection />
            <ActivitySection />
          </Animated.View>
        ) : null}

        <Animated.View style={circStyle}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Circles joined, ${joined.length}. Open Circles`}
            onPress={() => router.push('/circles')}
            style={({ pressed }) => [ps.card, ps.circles, pressed && { opacity: 0.85 }]}
          >
            <View>
              <Text style={ps.smallMuted}>Circles joined</Text>
              <Text style={ps.bigCount}>{joined.length}</Text>
            </View>
            <View style={ps.stack}>
              {faces.map((id, i) => (
                <View key={`${id}-${i}`} style={[ps.face, i > 0 && { marginLeft: -9 }]}>
                  <Avatar id={id} size={26} />
                </View>
              ))}
            </View>
            <Icon name="chevronRight" size={15} color="#5D6070" />
          </Pressable>
        </Animated.View>

        <View style={{ flexGrow: 1, minHeight: 24 }} />
        {me ? (
          <Animated.View style={discStyle}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Disconnect wallet"
              onPress={() =>
                Alert.alert(
                  'Disconnect wallet?',
                  'Teza8 forgets this wallet on this phone. Your funds are not touched.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Disconnect', style: 'destructive', onPress: () => resetWalletConnection(disconnect) },
                  ],
                )
              }
              style={({ pressed }) => [ps.disconnect, pressed && { opacity: 0.85 }]}
            >
              <Icon name="logout" size={17} color="#F0566A" />
              <Text style={ps.disconnectText}>Disconnect wallet</Text>
            </Pressable>
          </Animated.View>
        ) : null}
      </ScrollView>
      {picker ? (
        <AvatarPicker
          current={profile.avatar}
          onClose={() => setPicker(false)}
          onPick={(id) => {
            setPicker(false)
            if (id !== profile.avatar) profile.setAvatar(id)
          }}
        />
      ) : null}
    </SafeAreaView>
  )
}

/** Counts 0 → target over 1 s (from 300 ms) each time the screen is focused. */
function useCountUp(target: number | null) {
  const reduced = useReducedMotion()
  const [shown, setShown] = useState(target)
  const targetRef = useRef(target)
  const animating = useRef(false)
  useEffect(() => {
    targetRef.current = target
    if (!animating.current) setShown(target)
  }, [target])
  useFocusEffect(
    useCallback(() => {
      if (reduced || targetRef.current === null) return
      let raf = 0
      const start = Date.now() + 300
      animating.current = true
      const tick = () => {
        const q = Math.min(1, (Date.now() - start) / 1000)
        const e = q < 0 ? 0 : 1 - Math.pow(1 - q, 3)
        setShown((targetRef.current ?? 0) * e)
        if (q < 1) raf = requestAnimationFrame(tick)
        else animating.current = false
      }
      raf = requestAnimationFrame(tick)
      return () => {
        cancelAnimationFrame(raf)
        animating.current = false
      }
    }, [reduced]),
  )
  return shown
}

function IdentityCard({
  address,
  name,
  avatar,
  onSaveName,
  onEditAvatar,
  total,
  loading,
  change24h,
  line,
}: {
  address: string | null
  name: string
  avatar: number
  onSaveName: (n: string) => void
  onEditAvatar: () => void
  total: number | null
  loading: boolean
  change24h: number | null
  line: ReturnType<typeof portfolioLine>
}) {
  const reduced = useReducedMotion()
  const enter = useEntrance(0, 800)
  const card = useAnimatedStyle(() => {
    const p = enter.value
    return {
      opacity: enter.value,
      transform: [
        { perspective: 900 },
        { translateY: (1 - p) * 26 },
        { rotateX: `${(1 - p) * 16}deg` },
        { scale: 0.97 + 0.03 * p },
      ],
    }
  })
  const [width, setWidth] = useState(0)
  const value = useCountUp(total)
  const up = (change24h ?? 0) >= 0

  // avatar pop after a new pick
  const pop = useSharedValue(1)
  const lastAvatar = useRef(avatar)
  useEffect(() => {
    if (lastAvatar.current === avatar) return
    lastAvatar.current = avatar
    if (reduced) return
    pop.set(0.6)
    pop.set(withSpring(1, { damping: 9, stiffness: 220 }))
  }, [avatar, reduced, pop])
  const popStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pop.value }],
    opacity: 0.3 + 0.7 * Math.min(1, (pop.value - 0.6) / 0.4),
  }))

  return (
    <Animated.View style={[ps.idCard, { transformOrigin: '50% 100%' }, card]}>
      <Watermark />
      <View style={ps.idTop}>
        <View style={ps.brand}>
          <Svg width={11} height={14} viewBox="0 0 26 30">
            <Circle cx={13} cy={8.5} r={5.6} fill="none" stroke="#7C7F8C" strokeWidth={3} />
            <Circle cx={13} cy={20.5} r={6.4} fill="none" stroke="#7C7F8C" strokeWidth={3} />
          </Svg>
          <Text style={ps.brandText}>TEZA8</Text>
        </View>
        <View style={ps.net}>
          <View style={ps.netDot} />
          <Text style={ps.netText}>Solana</Text>
        </View>
      </View>

      <View style={ps.idMain}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Change profile picture"
          onPress={onEditAvatar}
          hitSlop={4}
          style={ps.avWrap}
        >
          <View style={ps.avRing} />
          <Animated.View style={popStyle}>
            <Avatar id={avatar} size={64} />
          </Animated.View>
          <View style={ps.avBadge}>
            <Icon name="edit" size={11} color="#DFE2EE" />
          </View>
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <NameRow name={name} onSave={onSaveName} />
          {address ? <AddressRow address={address} /> : <Text style={ps.addrText}>No wallet connected</Text>}
        </View>
      </View>

      {address ? (
        <>
          <Perforation />
          <View style={ps.idBottom}>
            <View style={ps.rowBetween}>
              <Text style={ps.smallMuted}>Wallet value</Text>
              {change24h !== null ? (
                <View style={[ps.dchip, { backgroundColor: up ? 'rgba(46,189,107,0.1)' : 'rgba(240,86,106,0.1)' }]}>
                  <Text style={[ps.dchipText, { color: up ? colors.green : '#F0566A' }]}>
                    {up ? '+' : '−'}
                    {Math.abs(change24h).toFixed(2)}%
                  </Text>
                  <Text style={[ps.dchipText, { color: up ? colors.green : '#F0566A', fontFamily: fonts.medium }]}>
                    24h
                  </Text>
                </View>
              ) : null}
            </View>
            <Text style={ps.value}>{value !== null ? formatUsd(value) : loading ? '…' : '—'}</Text>
          </View>
          <View
            style={{ height: line ? 46 : 14, marginTop: 6, marginHorizontal: -1 }}
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          >
            {line && width > 0 ? (
              <DrawIn width={width} height={46} delay={350} duration={1400}>
                <LiveSparkline
                  values={line.values}
                  live={total}
                  changePct={line.changePct}
                  width={width}
                  height={46}
                  strokeWidth={2}
                  dot={3.3}
                  fill={0.3}
                  points={80}
                />
              </DrawIn>
            ) : null}
          </View>
        </>
      ) : (
        <View style={{ height: 14 }} />
      )}
    </Animated.View>
  )
}

/** The big faint 8 in the card's corner: draws itself in, then a small violet light laps its top ring. */
function Watermark() {
  const reduced = useReducedMotion()
  const focused = useIsFocused()
  const draw = useEntrance(250, 1300)
  const orbit = useSharedValue(0)
  const show = useSharedValue(0)
  useEffect(() => {
    if (reduced || !focused) {
      cancelAnimation(orbit)
      show.set(0)
      return
    }
    orbit.set(0)
    show.set(withDelay(1550, withTiming(1, { duration: 400 })))
    orbit.set(withDelay(1550, withRepeat(withTiming(1, { duration: 7000, easing: Easing.linear }), -1, false)))
    return () => cancelAnimation(orbit)
  }, [reduced, focused, orbit, show])
  const top = useAnimatedProps(() => ({ strokeDashoffset: WM_LEN[0] * (1 - draw.value) }))
  const bottom = useAnimatedProps(() => ({ strokeDashoffset: WM_LEN[1] * (1 - draw.value) }))
  return (
    <View pointerEvents="none" style={ps.wm}>
      <Svg width={190} height={230} viewBox="0 0 190 230">
        <APath
          animatedProps={top}
          d={ringPath(WM.top.cx, WM.top.cy, WM.top.r)}
          fill="none"
          stroke="#1C1D23"
          strokeWidth={11}
          strokeDasharray={`${WM_LEN[0]} ${WM_LEN[0]}`}
        />
        <APath
          animatedProps={bottom}
          d={ringPath(WM.bottom.cx, WM.bottom.cy, WM.bottom.r)}
          fill="none"
          stroke="#1C1D23"
          strokeWidth={11}
          strokeDasharray={`${WM_LEN[1]} ${WM_LEN[1]}`}
        />
        {[0, 1, 2, 3, 4, 5].map((k) => (
          <OrbitDot key={k} k={k} orbit={orbit} show={show} />
        ))}
      </Svg>
    </View>
  )
}

function ringPath(cx: number, cy: number, r: number) {
  return `M${cx} ${cy - r} a${r} ${r} 0 1 1 0 ${2 * r} a${r} ${r} 0 1 1 0 ${-2 * r}`
}

function OrbitDot({ k, orbit, show }: { k: number; orbit: SharedValue<number>; show: SharedValue<number> }) {
  const props = useAnimatedProps(() => {
    const ang = (orbit.value - k * 0.012) * Math.PI * 2 - Math.PI / 2
    return {
      cx: WM.top.cx + WM.top.r * Math.cos(ang),
      cy: WM.top.cy + WM.top.r * Math.sin(ang),
      opacity: (0.55 - k * 0.085) * show.value,
    }
  })
  return <ACircle animatedProps={props} r={2.4 - k * 0.3} fill="#8F7BFF" />
}

/** Dashed tear line with two half-circle notches cut into the card's edges. */
function Perforation() {
  const [w, setW] = useState(0)
  return (
    <View style={ps.perf} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <View style={[ps.notch, { left: -9 }]} />
      <View style={[ps.notch, { right: -9 }]} />
      {w > 0 ? (
        <Svg width={w - 36} height={2} style={{ marginLeft: 18 }}>
          <Line x1={0} y1={1} x2={w - 36} y2={1} stroke="#2C2D35" strokeWidth={1} strokeDasharray="4 4" />
        </Svg>
      ) : null}
    </View>
  )
}

/** A small check that draws itself in. */
function DrawnCheck({ size = 12, color = colors.green }: { size?: number; color?: string }) {
  const reduced = useReducedMotion()
  const p = useSharedValue(reduced ? 1 : 0)
  useEffect(() => {
    if (!reduced) p.set(withTiming(1, { duration: 350, easing: Easing.out(Easing.cubic) }))
  }, [reduced, p])
  const props = useAnimatedProps(() => ({ strokeDashoffset: 22 * (1 - p.value) }))
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <APath
        animatedProps={props}
        d="M5 12.5l4.5 4.5L19 7.5"
        fill="none"
        stroke={color}
        strokeWidth={2.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="22 22"
      />
    </Svg>
  )
}

function NameRow({ name, onSave }: { name: string; onSave: (n: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const [saved, setSaved] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  const save = () => {
    onSave(draft)
    setEditing(false)
    setSaved(true)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setSaved(false), 1400)
  }
  if (editing)
    return (
      <View style={ps.nameRow}>
        <RNTextInput
          value={draft}
          onChangeText={setDraft}
          autoFocus
          autoCapitalize="words"
          autoCorrect={false}
          maxLength={MAX_NAME_LENGTH + 1}
          returnKeyType="done"
          onSubmitEditing={save}
          placeholder="Your name"
          placeholderTextColor={colors.faint}
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          accessibilityLabel="Your name"
          style={ps.nameInput}
        />
        <Pressable accessibilityRole="button" accessibilityLabel="Save name" onPress={save} style={ps.save}>
          <Text style={ps.saveText}>Save</Text>
        </Pressable>
      </View>
    )
  return (
    <View style={ps.nameRow}>
      <Text style={ps.name} numberOfLines={1}>
        {name || 'Add your name'}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Edit name"
        hitSlop={8}
        onPress={() => {
          setDraft(name)
          setEditing(true)
        }}
        style={ps.editBtn}
      >
        {saved ? <DrawnCheck /> : <Icon name="edit" size={12} color="#9DA0AC" />}
      </Pressable>
    </View>
  )
}

function AddressRow({ address }: { address: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  const copy = async () => {
    await Clipboard.setStringAsync(address)
    setCopied(true)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), 1500)
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={copied ? 'Address copied' : 'Copy wallet address'}
      onPress={copy}
      style={ps.addrRow}
    >
      <Text style={[ps.addrText, copied && { color: colors.green, fontFamily: fonts.medium }]}>
        {copied ? 'Copied' : shortAddress(address)}
      </Text>
      <View style={ps.copyBtn}>{copied ? <DrawnCheck /> : <Icon name="copy" size={12} color="#9DA0AC" />}</View>
    </Pressable>
  )
}

type Market = { image?: string; sparkline_in_7d?: { price: number[] } }

function HoldingsCard({
  holdings,
  icons,
  loading,
  failed,
  onOpen,
}: {
  holdings: PricedHolding[]
  icons: Map<string, Market>
  loading: boolean
  failed: boolean
  onOpen: (coinId: string) => void
}) {
  const slices = useMemo(() => allocation(holdings), [holdings])
  const grow = useEntrance(450, 900)
  const [barW, setBarW] = useState(0)
  const gaps = Math.max(0, slices.length - 1) * 3
  return (
    <View style={[ps.card, { paddingBottom: 2 }]}>
      <View style={ps.rowBetween}>
        <Text style={ps.cardTitle}>Holdings</Text>
        <Text style={ps.smallMuted}>
          {holdings.length} {holdings.length === 1 ? 'asset' : 'assets'}
        </Text>
      </View>
      {slices.length ? (
        <>
          <View style={ps.alloc} onLayout={(e) => setBarW(e.nativeEvent.layout.width)}>
            {barW > 0
              ? slices.map((s) => (
                  <AllocSegment
                    key={s.symbol}
                    color={s.color}
                    width={Math.max(3, (barW - gaps) * s.share)}
                    grow={grow}
                  />
                ))
              : null}
          </View>
          <View style={ps.legend}>
            {slices.slice(0, 4).map((s) => (
              <View key={s.symbol} style={ps.legendItem}>
                <View style={[ps.legendDot, { backgroundColor: s.color }]} />
                <Text style={ps.legendText}>
                  {s.symbol} {sharePct(s.share)}
                </Text>
              </View>
            ))}
          </View>
        </>
      ) : null}
      <View style={ps.holdList}>
        {loading && !holdings.length ? <Text style={[ps.smallMuted, { paddingVertical: 12 }]}>Loading…</Text> : null}
        {!loading && !holdings.length && !failed ? (
          <Text style={[ps.smallMuted, { paddingVertical: 12 }]}>No tokens in this wallet yet.</Text>
        ) : null}
        {failed ? <Text style={[ps.smallMuted, { paddingVertical: 12 }]}>Could not load holdings.</Text> : null}
        {holdings.map((h, i) => {
          const m = h.coinId ? icons.get(h.coinId) : undefined
          const canOpen = !!h.coinId && !h.coinId.startsWith('mint:')
          const up = (h.change24hPct ?? 0) >= 0
          return (
            <Pressable
              key={h.mint}
              disabled={!canOpen}
              onPress={() => canOpen && onOpen(h.coinId!)}
              accessibilityRole={canOpen ? 'button' : undefined}
              style={({ pressed }) => [ps.holdRow, i > 0 && ps.divider, pressed && { opacity: 0.75 }]}
            >
              {m?.image ? (
                <Image source={{ uri: m.image }} style={ps.coin} accessibilityIgnoresInvertColors />
              ) : (
                <View style={[ps.coin, ps.coinFallback]}>
                  <Text style={{ fontSize: 12, fontFamily: fonts.semibold, color: colors.muted }}>
                    {h.symbol.slice(0, 1)}
                  </Text>
                </View>
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={ps.holdSym} numberOfLines={1}>
                  {h.symbol}
                </Text>
                <Text style={ps.holdAmt} numberOfLines={1}>
                  {formatTokenAmount(h.amount)} {h.symbol}
                </Text>
              </View>
              <MiniLine
                values={m?.sparkline_in_7d?.price}
                stable={!!h.coinId && STABLE_COIN_IDS.has(h.coinId)}
                up={up}
                delay={450 + Math.min(i, 5) * 100}
              />
              <View style={{ alignItems: 'flex-end', minWidth: 74 }}>
                <Text style={ps.holdVal}>{h.valueUsd !== null ? formatUsd(h.valueUsd) : '—'}</Text>
                {h.change24hPct !== null ? (
                  <Text style={[ps.holdChg, { color: up ? colors.green : '#F0566A' }]}>
                    {up ? '+' : '−'}
                    {Math.abs(h.change24hPct).toFixed(2)}%
                  </Text>
                ) : null}
              </View>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

function AllocSegment({ color, width, grow }: { color: string; width: number; grow: SharedValue<number> }) {
  const a = useAnimatedStyle(() => ({ width: width * grow.value }))
  return <Animated.View style={[{ height: 6, borderRadius: 3, backgroundColor: color }, a]} />
}

/** 62×26 seven-day line for a holding row; stablecoins draw flat and grey. Draws in from the left. */
function MiniLine({ values, stable, up, delay }: { values?: number[]; stable: boolean; up: boolean; delay: number }) {
  const W = 62
  const H = 26
  const pts = useMemo(() => {
    if (!values || values.length < 2) return ''
    const s = sparkline(values, W, H, 3)
    if (!stable) return s.points
    return s.points
      .split(' ')
      .map((p) => {
        const [x, y] = p.split(',').map(Number)
        return `${x},${(H / 2 + (y - H / 2) * 0.25).toFixed(1)}`
      })
      .join(' ')
  }, [values, stable])
  const lineUp = useMemo(() => {
    if (!values || values.length < 2) return up
    return values[values.length - 1] >= values[0]
  }, [values, up])
  if (!pts) return <View style={{ width: W, height: H, marginRight: 10 }} />
  const color = stable ? '#7C7F8C' : lineUp ? colors.green : '#F0566A'
  return (
    <View style={{ marginRight: 10 }}>
      <DrawIn width={W} height={H} delay={delay} duration={900}>
        <Svg width={W} height={H}>
          <Polyline
            points={pts}
            fill="none"
            stroke={color}
            strokeWidth={1.5}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </Svg>
      </DrawIn>
    </View>
  )
}

function AvatarPicker({
  current,
  onClose,
  onPick,
}: {
  current: number
  onClose: () => void
  onPick: (id: number) => void
}) {
  const [sel, setSel] = useState(current)
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.6)' }]} onPress={onClose} />
        <SafeAreaView edges={['bottom']} style={ps.picker}>
          <View style={ps.grab} />
          <View style={[ps.rowBetween, { marginBottom: 14 }]}>
            <Text style={ps.pickerTitle}>Profile picture</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={ps.iconBtn}>
              <Icon name="close" size={15} color="#B5B8C4" />
            </Pressable>
          </View>
          <View style={ps.grid}>
            {ALL_AVATARS.map((id) => (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityState={{ selected: id === sel }}
                accessibilityLabel={`Picture ${id + 1}`}
                onPress={() => setSel(id)}
                style={({ pressed }) => [ps.gridCell, { transform: [{ scale: pressed ? 0.9 : 1 }] }]}
              >
                <View style={[ps.gridRing, id === sel && { borderColor: colors.accent }]}>
                  <Avatar id={id} size={42} />
                </View>
              </Pressable>
            ))}
          </View>
          <Pressable accessibilityRole="button" onPress={() => onPick(sel)} style={ps.done}>
            <Text style={{ fontSize: 15, fontFamily: fonts.semibold, color: '#FFFFFF' }}>Done</Text>
          </Pressable>
        </SafeAreaView>
      </View>
    </Modal>
  )
}

const ps = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: { height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
  topTitle: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
    fontSize: 16,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  body: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 20 },
  idCard: {
    borderRadius: 22,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  wm: { position: 'absolute', right: -58, top: -26, width: 190, height: 230 },
  idTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 15,
    paddingHorizontal: 16,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  brandText: { fontSize: 11, fontFamily: fonts.semibold, letterSpacing: 2.2, color: '#7C7F8C' },
  net: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 8,
    backgroundColor: '#1D1E24',
    borderWidth: 1,
    borderColor: '#26272E',
  },
  netDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.green },
  netText: { fontSize: 11.5, color: '#9DA0AC' },
  idMain: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 18 },
  avWrap: { width: 64, height: 64 },
  avRing: {
    position: 'absolute',
    left: -4,
    top: -4,
    right: -4,
    bottom: -4,
    borderRadius: 36,
    borderWidth: 1.5,
    borderColor: '#2A2B33',
  },
  avBadge: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    width: 23,
    height: 23,
    borderRadius: 12,
    backgroundColor: colors.border,
    borderWidth: 2,
    borderColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 34 },
  name: { fontSize: 23, fontFamily: fonts.semibold, letterSpacing: -0.5, color: colors.text, flexShrink: 1 },
  nameInput: {
    flex: 1,
    height: 34,
    paddingHorizontal: 10,
    paddingVertical: 0,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: '#12131A',
    color: colors.text,
    fontSize: 18,
    fontFamily: fonts.semibold,
  },
  save: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 9,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: { fontSize: 13, fontFamily: fonts.semibold, color: '#FFFFFF' },
  editBtn: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: '#1F2027',
    borderWidth: 1,
    borderColor: '#2A2B33',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addrRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 7, alignSelf: 'flex-start' },
  addrText: { fontSize: 13, color: '#B5B8C4', letterSpacing: 0.3, fontFamily: 'monospace' },
  copyBtn: {
    width: 24,
    height: 24,
    borderRadius: 7,
    backgroundColor: '#1F2027',
    borderWidth: 1,
    borderColor: '#2A2B33',
    alignItems: 'center',
    justifyContent: 'center',
  },
  perf: { height: 2, justifyContent: 'center' },
  notch: {
    position: 'absolute',
    top: -8,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  idBottom: { paddingTop: 14, paddingHorizontal: 16 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  smallMuted: { fontSize: 12.5, color: '#7C7F8C' },
  value: {
    fontSize: 30,
    lineHeight: 38,
    fontFamily: fonts.bold,
    letterSpacing: -1,
    marginTop: 3,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  dchip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 9,
  },
  dchipText: { fontSize: 12.5, fontFamily: fonts.semibold, fontVariant: ['tabular-nums'] },
  card: {
    marginTop: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTitle: { fontSize: 15, fontFamily: fonts.semibold, color: colors.text },
  alloc: { flexDirection: 'row', gap: 3, height: 6, marginTop: 12 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginTop: 9 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 7, height: 7, borderRadius: 2 },
  legendText: { fontSize: 12, color: '#9DA0AC' },
  holdList: { marginTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#22232A' },
  holdRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 10 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#22232A' },
  coin: { width: 32, height: 32, borderRadius: 16 },
  coinFallback: { backgroundColor: colors.cardAlt, alignItems: 'center', justifyContent: 'center' },
  holdSym: { fontSize: 14.5, fontFamily: fonts.semibold, color: colors.text },
  holdAmt: { fontSize: 12.5, color: '#7C7F8C' },
  holdVal: { fontSize: 14.5, fontFamily: fonts.semibold, color: colors.text, fontVariant: ['tabular-nums'] },
  holdChg: { fontSize: 12.5, fontVariant: ['tabular-nums'] },
  circles: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  bigCount: { fontSize: 26, lineHeight: 32, fontFamily: fonts.bold, letterSpacing: -0.6, color: colors.text },
  stack: { flexDirection: 'row', marginLeft: 'auto' },
  face: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: colors.card, overflow: 'hidden' },
  disconnect: {
    height: 50,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: '#2A1D22',
  },
  disconnectText: { fontSize: 14.5, fontFamily: fonts.semibold, color: '#F0566A' },
  picker: {
    backgroundColor: '#111216',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
  },
  grab: { width: 38, height: 4, borderRadius: 2, backgroundColor: '#2C2D36', alignSelf: 'center', marginBottom: 12 },
  pickerTitle: { fontSize: 17, fontFamily: fonts.semibold, color: colors.text },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 },
  gridCell: { width: `${100 / 6}%`, alignItems: 'center' },
  gridRing: { padding: 2, borderRadius: 25, borderWidth: 2, borderColor: 'transparent' },
  done: {
    marginTop: 18,
    height: 50,
    borderRadius: 15,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
