import { useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useKeyboardInset } from '@/services/keyboard'
import { OrbitLogo } from '@/components/orbit-logo'
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition'
import { Attribution, H2, IconButton, Muted, NetworkPill, Row, styles, Text, TextInput } from '@/components/ui'
import { Icon } from '@/components/icon'
import { colors, radius, space } from '@/constants/theme'
import { useSettings } from '@/components/settings-provider'
import {
  useCircleMeta,
  useCircles,
  useGenesis,
  useLabels,
  useMarket,
  usePortfolio,
  useWalletAddress,
} from '@/services/hooks'
import { useQueryClient } from '@tanstack/react-query'
import { fetchCirclePayments } from '@/services/solana'
import type { CirclePayment } from '@/lib/chain/payments'
import type { PredRound } from '@/lib/predict'
import { loadAddressBook } from '@/services/contacts'
import { respond } from '@/services/assistant'
import { askOrbit } from '@/services/ai'
import { speak, stopSpeaking } from '@/services/tts'
import { clearChat, loadAlerts, loadChat, saveChat } from '@/services/storage'
import { parseIntent } from '@/lib/intents'
import { buildAssistantContext, ChatMessage, mentionsPrice } from '@/lib/ai'
import { COINGECKO_ATTRIBUTION, SKR_COINGECKO_ID } from '@/lib/config'
import { usdPrice } from '@/lib/pricing'
import { tokensFor } from '@/lib/tokens'

const INTRO =
  'Ask about any coin, your wallet, your Circles and who has paid, or your prediction rounds. I can also start a payment; you always confirm it in your wallet.'

const SUGGESTIONS = [
  'How much is my wallet worth?',
  "What's trending on CoinGecko?",
  'How did SOL do this week?',
  'When is my next Circle payout?',
]

export default function VoiceScreen() {
  const router = useRouter()
  const address = useWalletAddress()
  const { settings } = useSettings()
  const { circles } = useCircles()
  const { labels } = useLabels()
  const portfolio = usePortfolio()
  const market = useMarket()
  const { meta } = useCircleMeta()
  const genesis = useGenesis()
  const qc = useQueryClient()
  const [listening, setListening] = useState(false)
  const [partial, setPartial] = useState('')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [chat, setChat] = useState<ChatMessage[]>([])
  const chatRef = useRef<ChatMessage[]>([])
  const scroll = useRef<any>(null)

  useEffect(() => {
    loadChat().then((c) => {
      chatRef.current = c
      setChat(c)
      setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50)
    })
    return () => stopSpeaking()
  }, [])

  useSpeechRecognitionEvent('start', () => setListening(true))
  useSpeechRecognitionEvent('end', () => setListening(false))
  useSpeechRecognitionEvent('result', (e) => {
    const text = e.results[0]?.transcript ?? ''
    setPartial(text)
    if (e.isFinal && text) {
      setPartial('')
      handle(text)
    }
  })
  useSpeechRecognitionEvent('error', (e) => {
    setListening(false)
    if (e.error !== 'aborted' && e.error !== 'no-speech')
      push({ role: 'assistant', content: `Mic problem (${e.error}). You can type instead.` }, false)
  })

  function push(m: ChatMessage, persist = true) {
    const next = [...chatRef.current, { ...m, at: Date.now() }]
    chatRef.current = next
    setChat(next)
    if (persist) saveChat(next).catch(() => {})
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50)
    return next
  }

  function livePrices(): Record<string, number | null> {
    const prices = market.data ?? {}
    const out: Record<string, number | null> = {}
    for (const t of tokensFor()) out[t.symbol] = usdPrice(prices, t.coingeckoId)
    out.SKR = usdPrice(prices, SKR_COINGECKO_ID)
    return out
  }

  /** Everything else Ask should know: who has paid in each Circle, member names, prediction rounds, alerts. */
  async function gatherAppState() {
    const within = <T,>(p: Promise<T>, ms: number, fallback: T) =>
      Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), ms))])
    const mineCircles = circles.filter((c) => !address || c.members.includes(address)).slice(0, 8)
    const payments: Record<string, CirclePayment[]> = {}
    await Promise.all(
      mineCircles.map(async (c) => {
        payments[c.id] = await within(
          qc.fetchQuery({ queryKey: ['payments', c.id], queryFn: () => fetchCirclePayments(c), staleTime: 60_000 }),
          5_000,
          [] as CirclePayment[],
        )
      }),
    )
    const names: Record<string, string> = {}
    const hosts: Record<string, string> = {}
    for (const c of mineCircles) {
      const m = meta[c.id]
      if (m?.host) hosts[c.id] = m.host
      for (const a of c.members) {
        const n = labels[a] || m?.profiles[a]?.name
        if (n) names[a] = n
      }
    }
    const predictions: PredRound[] = mineCircles.flatMap(
      (c) =>
        (qc.getQueriesData<PredRound[]>({ queryKey: ['pred-rounds'] }).find(([k]) => k[2] === c.id)?.[1] ??
          []) as PredRound[],
    )
    const alerts = (await loadAlerts().catch(() => [])).map((a) => ({
      symbol: a.symbol,
      condition: a.condition,
      value: a.value,
    }))
    return { payments, names, hosts, predictions, alerts }
  }

  async function handle(text: string) {
    stopSpeaking()
    const history = push({ role: 'user', content: text })
    setBusy(true)
    const addressBook = await loadAddressBook(labels).catch(() => [])
    const appCtx = { address, proxyUrl: settings.proxyUrl, circles, addressBook }
    let replyText = ''
    let coingecko = false
    let offline = false
    let navigate: Awaited<ReturnType<typeof respond>>['navigate']
    try {
      const extra = await gatherAppState()
      const context = buildAssistantContext({
        address,
        userName: settings.name,
        ...extra,
        settings: {
          notifications: settings.notifications,
          voiceReplies: settings.voiceReplies,
          avatarId: settings.avatarId,
        },
        genesis: genesis.data ? genesis.data.length > 0 : null,
        network: settings.network,
        walletUsd: portfolio.data?.totalUsd ?? null,
        walletChange24hUsd: portfolio.data?.change24hUsd ?? null,
        holdings: portfolio.data?.holdings.map((h) => ({ symbol: h.symbol, amount: h.amount, valueUsd: h.valueUsd })),
        circles,
        prices: livePrices(),
        contacts: [...new Set(addressBook.map((a) => a.name))],
      })
      const ai = await askOrbit(settings.proxyUrl, history, context)
      replyText = ai.reply
      coingecko = ai.usedCoinGecko || mentionsPrice(ai.reply)
      if (ai.intent) {
        // Money moves only through the confirm screen + wallet signature, never from the model.
        const r = await respond(ai.intent, appCtx)
        navigate = r.navigate
        if (!r.navigate || !replyText) replyText = r.text
      }
    } catch {
      // AI unavailable (offline, quota, timeout): the on-device parser still handles the basics.
      offline = true
      try {
        const r = await respond(parseIntent(text), appCtx)
        replyText = r.text
        navigate = r.navigate
        coingecko = !!r.usedCoinGecko || mentionsPrice(r.text)
      } catch (e) {
        replyText = `Something went wrong: ${e instanceof Error ? e.message : String(e)}`
      }
    }
    push({ role: 'assistant', content: replyText, coingecko, offline })
    setBusy(false)
    if (settings.voiceReplies) speak(settings.proxyUrl, replyText).catch(() => false)
    if (navigate) router.push(navigate)
  }

  async function startMic() {
    stopSpeaking()
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
    if (!perm.granted)
      return push(
        { role: 'assistant', content: 'Microphone permission is off. You can type your question below.' },
        false,
      )
    if (!ExpoSpeechRecognitionModule.isRecognitionAvailable())
      return push(
        { role: 'assistant', content: 'Speech recognition is not available on this phone. Type your question below.' },
        false,
      )
    ExpoSpeechRecognitionModule.start({
      lang: 'en-US',
      interimResults: true,
      continuous: false,
      contextualStrings: [
        'USDC',
        'USDT',
        'SOL',
        'bitcoin',
        'ethereum',
        'litecoin',
        'SKR',
        'Seeker',
        'CoinGecko',
        'circle',
        'payout',
        ...circles.map((c) => c.name),
        ...Object.values(labels),
      ],
    })
  }

  async function onClear() {
    stopSpeaking()
    await clearChat().catch(() => {})
    chatRef.current = []
    setChat([])
  }

  const send = () => {
    const t = typed.trim()
    if (!t || busy) return
    setTyped('')
    handle(t)
  }
  const started = chat.some((m) => m.role === 'user')
  // The tab bar hides while typing, so the input sits right on top of the keyboard.
  const keyboard = useKeyboardInset()
  useEffect(() => {
    if (keyboard) setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50)
  }, [keyboard])

  const empty = !started && !chat.length

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={{ flex: 1, paddingBottom: keyboard }}>
        {/* Header */}
        <View style={ask.header}>
          <OrbitLogo size={36} />
          <View style={{ flex: 1, gap: 1 }}>
            <Row style={{ justifyContent: 'flex-start', gap: space.sm }}>
              <H2>Ask Orbit</H2>
              <NetworkPill />
            </Row>
            <Muted style={{ fontSize: 12 }} numberOfLines={1}>
              {busy ? 'Thinking…' : listening ? 'Listening…' : 'Coins, your wallet and your Circles'}
            </Muted>
          </View>
          {chat.length ? <IconButton name="trash" label="Clear conversation" onPress={onClear} /> : null}
        </View>

        {/* Conversation */}
        <ScrollView
          ref={scroll}
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.md },
            empty && { flexGrow: 1, justifyContent: 'center' },
          ]}
        >
          {empty ? (
            <View style={{ alignItems: 'center', gap: space.md, paddingHorizontal: space.sm }}>
              <OrbitLogo size={56} />
              <H2 style={{ textAlign: 'center' }}>
                {settings.name.trim() ? `Hi ${settings.name.trim()}, what can I do?` : 'What can I do for you?'}
              </H2>
              <Muted style={{ textAlign: 'center' }}>{INTRO}</Muted>
              <View style={ask.suggestions}>
                {SUGGESTIONS.map((q) => (
                  <Pressable
                    key={q}
                    accessibilityRole="button"
                    onPress={() => handle(q)}
                    style={({ pressed }) => [ask.suggestion, pressed && { backgroundColor: colors.cardAlt }]}
                  >
                    <Text style={{ fontSize: 14, color: colors.text, flex: 1 }}>{q}</Text>
                    <Icon name="chevronRight" size={16} color={colors.faint} />
                  </Pressable>
                ))}
              </View>
            </View>
          ) : (
            chat.map((m, i) =>
              m.role === 'user' ? (
                <View key={i} style={{ alignSelf: 'flex-end', maxWidth: '85%' }}>
                  <View style={[ask.bubble, ask.userBubble]}>
                    <Text style={{ color: colors.onAccent, fontSize: 15, lineHeight: 21 }}>{m.content}</Text>
                  </View>
                </View>
              ) : (
                <View key={i} style={ask.assistantRow}>
                  <OrbitLogo size={28} />
                  <View style={{ flexShrink: 1, gap: 4 }}>
                    <View style={[ask.bubble, ask.assistantBubble]}>
                      <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21 }}>{m.content}</Text>
                    </View>
                    {m.coingecko || m.offline ? (
                      <Row style={{ justifyContent: 'flex-start', gap: space.sm, paddingLeft: 4 }}>
                        {m.coingecko ? (
                          <Text
                            accessibilityRole="link"
                            style={[styles.attribution, { fontSize: 11 }]}
                            onPress={() => Linking.openURL(COINGECKO_ATTRIBUTION.url)}
                          >
                            {COINGECKO_ATTRIBUTION.text}
                          </Text>
                        ) : null}
                        {m.offline ? <Muted style={{ fontSize: 11 }}>Offline mode</Muted> : null}
                      </Row>
                    ) : null}
                  </View>
                </View>
              ),
            )
          )}
          {partial ? (
            <View style={{ alignSelf: 'flex-end', maxWidth: '85%' }}>
              <View style={[ask.bubble, { backgroundColor: colors.accentSoft }]}>
                <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 21 }}>{partial}…</Text>
              </View>
            </View>
          ) : null}
          {busy ? (
            <View style={ask.assistantRow}>
              <OrbitLogo size={28} />
              <View style={[ask.bubble, ask.assistantBubble, { paddingVertical: 12 }]}>
                <ActivityIndicator size="small" color={colors.muted} />
              </View>
            </View>
          ) : null}
        </ScrollView>

        {/* Input bar, pinned above the keyboard (the tab bar hides while typing) */}
        <View style={ask.inputBar}>
          <View style={[ask.inputWrap, listening && { borderColor: colors.accent }]}>
            <TextInput
              value={typed}
              onChangeText={setTyped}
              placeholder={listening ? 'Listening…' : 'Ask about any coin, your wallet or Circles'}
              onSubmitEditing={send}
              returnKeyType="send"
              accessibilityLabel="Message"
              style={{ flex: 1, color: colors.text, fontSize: 15, paddingVertical: 10 }}
            />
            <IconButton
              name={listening ? 'stop' : 'mic'}
              label={listening ? 'Stop listening' : 'Speak'}
              active={listening}
              onPress={() => (listening ? ExpoSpeechRecognitionModule.stop() : startMic())}
            />
            <IconButton
              name="send"
              label="Send"
              active={!!typed.trim()}
              disabled={!typed.trim() || busy}
              onPress={send}
            />
          </View>
          {!keyboard ? <Attribution /> : null}
        </View>
      </View>
    </SafeAreaView>
  )
}

const ask = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  suggestions: { alignSelf: 'stretch', gap: space.sm, marginTop: space.sm },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  assistantRow: {
    alignSelf: 'flex-start',
    maxWidth: '90%',
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.sm,
  },
  bubble: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: radius.lg },
  userBubble: { backgroundColor: colors.accent, borderBottomRightRadius: 4 },
  assistantBubble: {
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderBottomLeftRadius: 4,
  },
  inputBar: {
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    paddingBottom: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: colors.card,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingLeft: space.lg,
    paddingRight: 6,
    paddingVertical: 4,
  },
})
