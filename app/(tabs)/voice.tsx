import { useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Linking, Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition'
import { Attribution, Button, Chip, Field, H1, Muted, Row, styles } from '@/components/ui'
import { colors } from '@/constants/theme'
import { useSettings } from '@/components/settings-provider'
import { useCircles, useLabels, useMarket, usePortfolio, useWalletAddress } from '@/services/hooks'
import { loadAddressBook } from '@/services/contacts'
import { respond } from '@/services/assistant'
import { askOrbit } from '@/services/ai'
import { speak, stopSpeaking } from '@/services/tts'
import { clearChat, loadChat, saveChat } from '@/services/storage'
import { parseIntent } from '@/lib/intents'
import { buildAssistantContext, ChatMessage, mentionsPrice } from '@/lib/ai'
import { COINGECKO_ATTRIBUTION, SKR_COINGECKO_ID } from '@/lib/config'
import { usdPrice } from '@/lib/pricing'
import { tokensFor } from '@/lib/tokens'

const GREETING =
  "Hi, I'm Orbit. Ask me about any coin's price, how your wallet is doing, or your Circles. I can also start a Circle payment or send tokens; you always confirm in your wallet."

const SUGGESTIONS = [
  'How much is my wallet worth?',
  "What's trending on CoinGecko?",
  'How did SOL do this week?',
  'When is my next Circle payout?',
  'Pay my circle in USDC',
]

export default function VoiceScreen() {
  const router = useRouter()
  const address = useWalletAddress()
  const { settings } = useSettings()
  const { circles } = useCircles()
  const { labels } = useLabels()
  const portfolio = usePortfolio()
  const market = useMarket()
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
    for (const t of tokensFor(settings.network)) out[t.symbol] = usdPrice(prices, t.coingeckoId)
    out.SKR = usdPrice(prices, SKR_COINGECKO_ID)
    return out
  }

  async function handle(text: string) {
    stopSpeaking()
    const history = push({ role: 'user', content: text })
    setBusy(true)
    const addressBook = await loadAddressBook(labels).catch(() => [])
    const appCtx = { address, network: settings.network, proxyUrl: settings.proxyUrl, circles, addressBook }
    let replyText = ''
    let coingecko = false
    let offline = false
    let navigate: Awaited<ReturnType<typeof respond>>['navigate']
    try {
      const context = buildAssistantContext({
        address,
        network: settings.network,
        walletUsd: portfolio.data?.totalUsd ?? null,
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

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={[styles.body, { flex: 1 }]}>
        <Row>
          <H1>Voice</H1>
          {chat.length ? (
            <Text
              accessibilityRole="button"
              onPress={onClear}
              style={{ color: colors.muted, fontSize: 14, padding: 6 }}
            >
              Clear chat
            </Text>
          ) : null}
        </Row>
        <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ gap: 8, paddingVertical: 8 }}>
          {[{ role: 'assistant', content: GREETING } as ChatMessage, ...chat].map((m, i) => (
            <View key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '85%', gap: 2 }}>
              <View
                style={{
                  backgroundColor: m.role === 'user' ? colors.accentSoft : colors.card,
                  paddingVertical: 10,
                  paddingHorizontal: 12,
                  borderRadius: 14,
                  borderBottomRightRadius: m.role === 'user' ? 4 : 14,
                  borderBottomLeftRadius: m.role === 'user' ? 14 : 4,
                }}
              >
                <Text style={{ color: colors.text, fontSize: 16 }}>{m.content}</Text>
              </View>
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
            </View>
          ))}
          {partial ? <Muted>{partial}…</Muted> : null}
          {busy ? <Muted>Thinking…</Muted> : null}
        </ScrollView>
        {!started ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0, flexShrink: 0 }}
            contentContainerStyle={{ gap: 8, alignItems: 'center', paddingVertical: 4 }}
          >
            {SUGGESTIONS.map((s) => (
              <Chip key={s} label={s} onPress={() => handle(s)} />
            ))}
          </ScrollView>
        ) : null}
        <View style={{ alignItems: 'center' }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={listening ? 'Stop listening' : 'Start listening'}
            onPress={() => (listening ? ExpoSpeechRecognitionModule.stop() : startMic())}
            style={{
              width: 72,
              height: 72,
              borderRadius: 36,
              backgroundColor: listening ? colors.red : colors.accent,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontSize: 30 }}>{listening ? '■' : '🎙'}</Text>
          </Pressable>
        </View>
        <Row style={{ gap: 8, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field
              label="Or type"
              value={typed}
              onChangeText={setTyped}
              placeholder="price of pepe"
              onSubmitEditing={send}
              returnKeyType="send"
            />
          </View>
          <Button title="Ask" onPress={send} />
        </Row>
        <Attribution />
      </View>
    </SafeAreaView>
  )
}
