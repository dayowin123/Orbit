import * as Haptics from 'expo-haptics'
import { useIsFocused, useNavigation, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, TextStyle, View } from 'react-native'
import Animated, { FadeIn, FadeInUp } from 'react-native-reanimated'
import { SafeAreaView } from 'react-native-safe-area-context'
import { TopGlow } from '@/components/top-glow'
import { useKeyboardInset } from '@/services/keyboard'
import { AnimatedTeza8Logo } from '@/components/teza8-logo-animated'
import { Reveal } from '@/components/motion'
import { AskOrb, OrbState } from '@/components/ask-orb'
import { BRAND } from '@/lib/brand'
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition'
import { Attribution, H2, IconButton, Muted, Row, styles, Text, TextInput } from '@/components/ui'
import { colors, fonts, radius, space } from '@/constants/theme'
import { useSettings } from '@/components/settings-provider'
import {
  useCircleMeta,
  useCircles,
  useCirclesPayments,
  useGenesis,
  useLabels,
  useMarket,
  usePaidMarks,
  usePortfolio,
  useWalletAddress,
} from '@/services/hooks'
import { useTeza8Portfolio, useTeza8Wallet } from '@/services/teza8-wallet'
import { useTokenTransfer } from '@/services/pay'
import { useProfile } from '@/services/profile'
import { useOpenPredictions } from '@/services/predict'
import { loadCachedActivity } from '@/services/activity'
import { createCircleQuick } from '@/services/circle-create'
import type { Intent } from '@/lib/intents'
import { feeTipFor, topUpCheck } from '@/lib/topup'
import { typedToBaseUnits } from '@/lib/send'
import { useQueryClient } from '@tanstack/react-query'
import { fetchCirclePayments } from '@/services/solana'
import type { CirclePayment } from '@/lib/chain/payments'
import type { PredRound } from '@/lib/predict'
import { loadAddressBook } from '@/services/contacts'
import { respond } from '@/services/assistant'
import { askTeza8 } from '@/services/ai'
import { onSpeakingChange, speak, stopSpeaking } from '@/services/tts'
import { clearChat, loadAlerts, loadChat, saveChat } from '@/services/storage'
import { parseIntent } from '@/lib/intents'
import {
  ActionCard,
  actionCardText,
  ASK_SCREEN_LABELS,
  askTarget,
  buildAssistantContext,
  isSafeAskRoute,
  Suggestion,
  ChatMessage,
  isNearDuplicate,
  lastAssistantReply,
  mentionsPrice,
  pickCircle,
  suggestionChips,
  withConversationExtras,
} from '@/lib/ai'
import { detectMarketQuestion, gateIntent, isPlaceholderReply, localAnswer, parseOpenRequest } from '@/lib/ask-local'
import { answerMarket } from '@/services/ask-market'
import { describeOutlook, detectOutlookRequest, Outlook, OUTLOOK_INSTRUCTION, outlookForContext } from '@/lib/outlook'
import { loadOutlooks } from '@/services/outlook'
import { COINGECKO_ATTRIBUTION, SKR_COINGECKO_ID } from '@/lib/config'
import { usdPrice } from '@/lib/pricing'
import { deploymentOf, tokensFor } from '@/lib/tokens'
import { friendlyError } from '@/lib/net-errors'

export default function VoiceScreen() {
  const router = useRouter()
  const navigation = useNavigation()
  const focused = useIsFocused()
  const address = useWalletAddress()
  const { settings } = useSettings()
  const { circles } = useCircles()
  const { labels } = useLabels()
  const portfolio = usePortfolio()
  const market = useMarket()
  const { meta } = useCircleMeta()
  const genesis = useGenesis()
  const qc = useQueryClient()
  const teza8 = useTeza8Wallet()
  const teza8Pf = useTeza8Portfolio()
  const transfer = useTokenTransfer()
  const profile = useProfile()
  const mineCircles = circles.filter((c) => !address || c.members.includes(address))
  const paymentsById = useCirclesPayments(address ? mineCircles : [])
  const marks = usePaidMarks()
  const openPreds = useOpenPredictions(
    mineCircles.map((c) => c.id),
    !!address && focused,
  )
  const [speaking, setSpeaking] = useState(false)
  useEffect(() => onSpeakingChange(setSpeaking), [])
  // The newest assistant reply types itself out; older ones show at once.
  const [freshAt, setFreshAt] = useState<number | null>(null)
  const [listening, setListening] = useState(false)
  const [partial, setPartial] = useState('')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [chat, setChat] = useState<ChatMessage[]>([])
  const chatRef = useRef<ChatMessage[]>([])
  const scroll = useRef<any>(null)
  // Guards against a double tap or a repeated speech result sending the same message twice.
  const busyRef = useRef(false)
  const lastSent = useRef<{ text: string; at: number }>({ text: '', at: 0 })
  const finalHeard = useRef(false)
  // The prompts asked most recently, so the chips never offer them again straight away.
  const [recent, setRecent] = useState<string[]>([])

  useEffect(() => {
    loadChat().then((c) => {
      chatRef.current = c
      setChat(c)
      setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50)
    })
    return () => stopSpeaking()
  }, [])

  useSpeechRecognitionEvent('start', () => {
    finalHeard.current = false
    setListening(true)
  })
  useSpeechRecognitionEvent('end', () => {
    setListening(false)
    setPartial('')
  })
  useSpeechRecognitionEvent('result', (e) => {
    // Some phones send more results after the final one: ignore them so no faded copy lingers.
    if (finalHeard.current) return
    const text = e.results[0]?.transcript ?? ''
    if (e.isFinal && text) {
      finalHeard.current = true
      setPartial('')
      handle(text)
      return
    }
    setPartial(text)
  })
  useSpeechRecognitionEvent('error', (e) => {
    setListening(false)
    if (e.error !== 'aborted' && e.error !== 'no-speech')
      push({ role: 'assistant', content: `Mic problem (${e.error}). You can type instead.` }, false)
  })

  function push(m: ChatMessage, persist = true) {
    const next = [...chatRef.current, { ...m, at: m.at ?? Date.now() }]
    chatRef.current = next
    setChat(next)
    if (persist) saveChat(next).catch(() => {})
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
    const payments: Record<string, CirclePayment[]> = {}
    await Promise.all(
      mineCircles.slice(0, 8).map(async (c) => {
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
    const cached: PredRound[] = mineCircles.flatMap(
      (c) =>
        (qc.getQueriesData<PredRound[]>({ queryKey: ['pred-rounds'] }).find(([k]) => k[2] === c.id)?.[1] ??
          []) as PredRound[],
    )
    // Open rounds in every Circle first (fresh), then the rounds seen on Circle screens.
    const seenIds = new Set<string>()
    const predictions = [...(openPreds.data ?? []), ...cached].filter((r) =>
      seenIds.has(r.id) ? false : (seenIds.add(r.id), true),
    )
    const activity = (await loadCachedActivity().catch(() => [])).slice(0, 10)
    const alerts = (await loadAlerts().catch(() => [])).map((a) => ({
      symbol: a.symbol,
      condition: a.condition,
      value: a.value,
    }))
    return { payments, names, hosts, predictions, alerts, activity }
  }

  function setCard(at: number | undefined, patch: Partial<ActionCard>) {
    const next = chatRef.current.map((m) => (m.at === at && m.card ? { ...m, card: { ...m.card, ...patch } } : m))
    chatRef.current = next
    setChat(next)
    saveChat(next).catch(() => {})
  }

  /** Opens a screen the user asked for, only from a tap, only to a whitelisted place. */
  function openPlace(link: string) {
    if (link === '/' || link === '/wallet') return (navigation as any).navigate('index')
    if (isSafeAskRoute(link)) return router.push(link as never)
  }

  /** The "Open ..." card for an explicit open request. */
  function openCard(m: ChatMessage) {
    const card = m.card
    if (!card || card.intent.type !== 'navigate') return
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    const intent = card.intent
    if (card.link) return openPlace(card.link)
    const target = askTarget(intent.screen)
    if (!target) return setCard(m.at, { state: 'failed', note: "I can't open that one." })
    if ('tab' in target) return (navigation as any).navigate(target.tab)
    return openPlace(target.path)
  }

  /** The user tapped Confirm on an action card. Money moves only after the wallet's own approval. */
  async function runCard(m: ChatMessage) {
    const card = m.card
    if (!card || card.state !== 'pending') return
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
    const intent = card.intent
    const fail = (note: string) => setCard(m.at, { state: 'failed', note })
    if (!address) return fail('Connect your wallet on Home first.')
    try {
      if (intent.type === 'pay_circle' || intent.type === 'send') {
        if (!card.navigate) return fail('Nothing to open.')
        setCard(m.at, { state: 'done', note: 'Opened. Check it there, then approve in Phantom.' })
        return router.push(card.navigate as never)
      }
      if (intent.type === 'create_circle') {
        setCard(m.at, { state: 'running' })
        const c = await createCircleQuick({
          name: intent.name,
          amountUsd: intent.amountUsd,
          cadence: intent.cadence,
          me: address,
          profile: { name: profile.name, avatar: profile.avatar },
        })
        qc.invalidateQueries({ queryKey: ['circles'] })
        qc.invalidateQueries({ queryKey: ['circle-meta'] })
        return setCard(m.at, {
          state: 'done',
          note: `${c.name} is ready. Share the invite so people can join.`,
          link: `/circle/${c.id}?share=1`,
        })
      }
      if (intent.type === 'move_to_teza8') {
        if (!teza8.address) return fail('Your Teza8 Wallet is still being set up. Try again in a moment.')
        if (!intent.amount) {
          setCard(m.at, { state: 'done', note: 'Opened Top up. Pick the amount there.' })
          return router.push({ pathname: '/topup', params: { coin: intent.token } } as never)
        }
        const dep = deploymentOf(intent.token)
        const amountRaw = typedToBaseUnits(String(intent.amount), 'coin', null, dep.decimals)
        const holdings = portfolio.data?.holdings ?? []
        const raw = (mint: string) => BigInt(holdings.find((h) => h.mint === mint)?.amountRaw ?? '0')
        const teza8Sol = BigInt(teza8Pf.data?.holdings.find((h) => h.mint === 'SOL')?.amountRaw ?? '0')
        const check = topUpCheck({
          coin: intent.token,
          amountRaw,
          phantomBalanceRaw: raw(dep.mint ?? 'SOL'),
          teza8SolRaw: teza8Sol,
          phantomSolRaw: raw('SOL'),
        })
        if (!check.ok) return fail(check.error)
        setCard(m.at, { state: 'running', note: 'Approve in Phantom' })
        const tip = feeTipFor(intent.token, teza8Sol)
        await transfer({
          recipient: teza8.address,
          mint: dep.mint,
          decimals: dep.decimals,
          amountRaw: amountRaw!,
          tipLamports: tip > 0n ? tip : undefined,
        })
        qc.invalidateQueries({ queryKey: ['portfolio'] })
        qc.invalidateQueries({ queryKey: ['activity'] })
        return setCard(m.at, {
          state: 'done',
          note: `Sent. ${intent.amount} ${intent.token} is on its way to your Teza8 Wallet.`,
          link: '/',
        })
      }
      if (intent.type === 'start_prediction' || intent.type === 'join_prediction') {
        const open = openPreds.data ?? []
        const pick = pickCircle(
          circles,
          address,
          intent.circle,
          open.map((r) => r.circleId),
        )
        if ('error' in pick) return fail(pick.error)
        const openHere = open.find((r) => r.circleId === pick.circle.id)
        const act = intent.type === 'join_prediction' || openHere ? 'join' : 'new'
        if (act === 'join' && !openHere && intent.type === 'join_prediction')
          return fail(`No prediction is open in ${pick.circle.name} right now. Ask me to start one.`)
        const q: string[] = ['tab=predict', `pact=${act}`]
        if (openHere) q.push(`round=${openHere.id}`)
        if (intent.type === 'start_prediction' && intent.asset) q.push(`pa=${intent.asset}`)
        if (intent.type === 'start_prediction' && intent.duration) q.push(`pd=${intent.duration}`)
        if (intent.guessUsd) q.push(`pg=${intent.guessUsd}`)
        setCard(m.at, {
          state: 'done',
          note:
            act === 'join'
              ? `Opened the round in ${pick.circle.name}. Add your stake and approve in Phantom.`
              : `Opened a new round in ${pick.circle.name}. Add your stake and approve in Phantom.`,
        })
        return router.push(`/circle/${pick.circle.id}?${q.join('&')}` as never)
      }
      fail('That action is not available yet.')
    } catch (e) {
      fail(friendlyError(e))
    }
  }

  /** A navigate intent becomes an "Open ..." card the user taps. Ask never opens a screen by itself. */
  function openCardFor(intent: Extract<Intent, { type: 'navigate' }>): { card?: ActionCard; text: string } {
    if (intent.screen === 'circle' && intent.circle) {
      const pick = pickCircle(circles, address, intent.circle)
      if ('error' in pick) return { text: pick.error }
      return {
        text: `Here's ${pick.circle.name}.`,
        card: { intent, state: 'pending', link: `/circle/${pick.circle.id}`, note: pick.circle.name },
      }
    }
    if (!askTarget(intent.screen)) return { text: "I can't open that one." }
    return {
      text: `Tap below to open ${ASK_SCREEN_LABELS[intent.screen] ?? 'it'}.`,
      card: { intent, state: 'pending' },
    }
  }

  /** Builds what Ask knows. Never throws: falls back to what is on screen. */
  async function buildContext(addressBook: { name: string }[]) {
    const extra = await gatherAppState().catch(() => ({}) as Partial<Awaited<ReturnType<typeof gatherAppState>>>)
    return buildAssistantContext({
      address,
      userName: settings.name,
      ...extra,
      settings: { voiceReplies: settings.voiceReplies, avatarId: settings.avatarId },
      showFullAddress: true,
      teza8Wallet: teza8.address
        ? {
            address: teza8.address,
            valueUsd: teza8Pf.data?.totalUsd ?? null,
            holdings: teza8Pf.data?.holdings.map((h) => ({ symbol: h.symbol, amount: h.amount, valueUsd: h.valueUsd })),
          }
        : null,
      genesis: genesis.data ? genesis.data.length > 0 : null,
      walletUsd: portfolio.data?.totalUsd ?? null,
      walletChange24hUsd: portfolio.data?.change24hUsd ?? null,
      holdings: portfolio.data?.holdings.map((h) => ({ symbol: h.symbol, amount: h.amount, valueUsd: h.valueUsd })),
      circles,
      prices: livePrices(),
      contacts: [...new Set(addressBook.map((a) => a.name))],
    })
  }

  async function handle(text: string, chip?: Suggestion) {
    const now = Date.now()
    if (busyRef.current) return
    if (lastSent.current.text === text && now - lastSent.current.at < 1500) return
    busyRef.current = true
    lastSent.current = { text, at: now }
    stopSpeaking()
    const history = push({ role: 'user', content: text })
    setRecent((r) => [chip?.prompt ?? text, ...r].slice(0, 3))
    setBusy(true)
    let replyText = ''
    let coingecko = false
    let offline = false
    let card: ActionCard | undefined
    try {
      const addressBook = await loadAddressBook(labels).catch(() => [])
      const appCtx = { address, proxyUrl: settings.proxyUrl, circles, addressBook }
      /** Any action becomes a card first. Screens only open from a tap on an "Open ..." card. */
      const lineUp = async (intent: Intent, fallbackText: string) => {
        if (intent.type === 'navigate') {
          const r = openCardFor(intent)
          card = r.card
          return isPlaceholderReply(fallbackText) ? r.text : fallbackText
        }
        if (intent.type === 'pay_circle' || intent.type === 'send') {
          const r = await respond(intent, appCtx)
          if (!r.navigate) return r.text
          card = { intent, state: 'pending', navigate: r.navigate }
          return isPlaceholderReply(fallbackText) ? r.text : fallbackText
        }
        if (actionCardText(intent)) {
          card = { intent, state: 'pending' }
          return isPlaceholderReply(fallbackText) ? (actionCardText(intent)?.detail ?? '') : fallbackText
        }
        const r = await respond(intent, appCtx)
        return r.text
      }
      /** Answers from the app's own data or CoinGecko, with no AI. Null when it is not a common question. */
      const answerLocally = async (ctx: Record<string, unknown> | null): Promise<string | null> => {
        const open = parseOpenRequest(text)
        if (open) return lineUp({ type: 'navigate', ...open }, '')
        if (ctx) {
          const mine = localAnswer(text, ctx)
          if (mine) return mine
        }
        const mq = detectMarketQuestion(text)
        if (mq) {
          const r = await answerMarket(settings.proxyUrl, mq).catch(() => null)
          if (r) {
            coingecko = r.usedCoinGecko
            return r.text
          }
        }
        return null
      }

      // Chips with a fixed answer or a ready action skip the AI round trip.
      if (chip?.intent) replyText = await lineUp(chip.intent, '')
      else if (chip?.reply) replyText = chip.reply
      else {
        const base = await buildContext(addressBook)
        if (chip) replyText = (await answerLocally(base)) ?? ''
        if (!replyText) {
          const outlookReq = detectOutlookRequest(text)
          const outlooks: Outlook[] = outlookReq
            ? await Promise.race([
                loadOutlooks(qc, settings.proxyUrl, outlookReq).catch(() => [] as Outlook[]),
                new Promise<Outlook[]>((r) => setTimeout(() => r([]), 6_000)),
              ])
            : []
          const extras = { outlook: outlooks.map(outlookForContext), outlookInstruction: OUTLOOK_INSTRUCTION }
          try {
            let ai = await askTeza8(settings.proxyUrl, history, withConversationExtras(base, extras))
            const previous = lastAssistantReply(history.slice(0, -1))
            if (!ai.intent && isNearDuplicate(ai.reply, previous)) {
              const again = await askTeza8(
                settings.proxyUrl,
                history,
                withConversationExtras(base, { ...extras, avoidRepeating: previous ?? '' }),
              ).catch(() => null)
              if (again && (again.reply || again.intent)) ai = again
            }
            // Only act when the user asked for it; a question always gets an answer in words.
            const intent = gateIntent(ai.intent, text)
            const dropped = !!ai.intent && !intent
            replyText = dropped || isPlaceholderReply(ai.reply) ? '' : ai.reply
            coingecko = ai.usedCoinGecko || mentionsPrice(ai.reply) || outlooks.length > 0
            if (intent) replyText = await lineUp(intent, replyText)
            if (!replyText) {
              coingecko = false
              replyText = (await answerLocally(base)) ?? ''
            }
            if (!replyText && dropped) {
              // The model reached for a screen instead of answering: ask once more for words.
              const again = await askTeza8(
                settings.proxyUrl,
                history,
                withConversationExtras(base, {
                  ...extras,
                  avoidRepeating:
                    'Answer the question in words from the app context. Do not open a screen or call any action.',
                }),
              ).catch(() => null)
              if (again && !again.intent && !isPlaceholderReply(again.reply)) {
                replyText = again.reply
                coingecko = again.usedCoinGecko || mentionsPrice(again.reply)
              }
            }
            if (!replyText) replyText = "I couldn't work that one out just now. Try asking it another way."
          } catch {
            // AI unavailable (offline, quota, timeout): answer from the app's data, then the basic parser.
            offline = true
            replyText = (await answerLocally(base)) ?? ''
            if (!replyText && outlooks.length) {
              replyText = outlooks
                .map((o, i) => {
                  const t = describeOutlook(o)
                  return i < outlooks.length - 1 ? t.replace(/ Not financial advice\.$/, '') : t
                })
                .join(' ')
              coingecko = true
            }
            if (!replyText) {
              const intent = parseIntent(text)
              if (intent.type === 'pay_circle' || intent.type === 'send') replyText = await lineUp(intent, '')
              else {
                const r = await respond(intent, appCtx)
                replyText = r.text
                coingecko = !!r.usedCoinGecko || mentionsPrice(r.text)
              }
            }
          }
        }
      }
    } catch (e) {
      replyText = friendlyError(e)
    }
    if (isPlaceholderReply(replyText) && !card)
      replyText = "I couldn't work that one out just now. Try asking it another way."
    const at = Date.now()
    setFreshAt(at)
    push({ role: 'assistant', content: replyText, coingecko, offline, at, ...(card ? { card } : {}) })
    busyRef.current = false
    setBusy(false)
    Haptics.selectionAsync().catch(() => {})
    if (settings.voiceReplies) speak(settings.proxyUrl, replyText).catch(() => false)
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
    if (!t || busyRef.current) return
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    setTyped('')
    handle(t)
  }
  const askChip = (chip: Suggestion) => {
    if (busyRef.current) return
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    handle(chip.prompt, chip)
  }
  const nameMap: Record<string, string> = {}
  for (const c of mineCircles)
    for (const a of c.members) {
      const n = labels[a] || meta[c.id]?.profiles[a]?.name
      if (n) nameMap[a] = n
    }
  const chips = suggestionChips({
    me: address,
    circles: mineCircles,
    payments: Object.fromEntries(Object.entries(paymentsById).filter((e): e is [string, CirclePayment[]] => !!e[1])),
    names: nameMap,
    predictions: openPreds.data,
    turn: chat.filter((m) => m.role === 'user').length,
    recent,
    paidMarks: marks,
  })
  const started = chat.some((m) => m.role === 'user')
  // The tab bar hides while typing, so the input sits right on top of the keyboard.
  const keyboard = useKeyboardInset()
  useEffect(() => {
    if (keyboard) setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50)
  }, [keyboard])

  const empty = !started && !chat.length
  const orbState: OrbState = busy ? 'thinking' : listening ? 'listening' : speaking ? 'speaking' : 'idle'
  const toggleMic = () => (listening ? ExpoSpeechRecognitionModule.stop() : startMic())
  // Only messages added in this session animate in, once each (keyed by time, never by index).
  const mountedAt = useRef(Date.now())

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <TopGlow />
      <View style={{ flex: 1, paddingBottom: keyboard }}>
        {/* Header */}
        <Reveal index={0} style={ask.header}>
          {!empty ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={listening ? 'Stop listening' : 'Tap to speak'}
              onPress={toggleMic}
            >
              <AskOrb size={46} state={orbState} active={focused} />
            </Pressable>
          ) : null}
          <View style={{ flex: 1, gap: 1 }}>
            <H2>Ask</H2>
            {busy || listening || speaking ? (
              <Row style={{ justifyContent: 'flex-start', gap: 6 }}>
                <View
                  style={[
                    ask.statusDot,
                    { backgroundColor: busy ? BRAND.violet : listening ? BRAND.blue : BRAND.green },
                  ]}
                />
                <Muted style={{ fontSize: 12 }}>
                  {busy ? 'Working on it' : listening ? 'Listening…' : 'Speaking…'}
                </Muted>
              </Row>
            ) : (
              <Muted style={{ fontSize: 12 }}>Ask anything. I know your Circles and wallets.</Muted>
            )}
          </View>
          {speaking ? <IconButton name="stop" label="Stop speaking" onPress={stopSpeaking} /> : null}
          {chat.length ? <IconButton name="trash" label="Clear conversation" onPress={onClear} /> : null}
        </Reveal>

        {/* Conversation */}
        <ScrollView
          ref={scroll}
          style={{ flex: 1 }}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.md },
            empty && { flexGrow: 1, justifyContent: 'center' },
          ]}
        >
          {empty ? (
            <View style={{ alignItems: 'center', gap: space.lg }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={listening ? 'Stop listening' : 'Tap to speak'}
                onPress={toggleMic}
              >
                <AskOrb size={200} state={orbState} active={focused} />
              </Pressable>
              <Reveal index={1} style={{ alignItems: 'center', gap: 6 }}>
                <Text style={ask.hello}>{settings.name.trim() ? `Hi ${settings.name.trim()}` : 'Hi there'}</Text>
                <Muted style={{ textAlign: 'center' }}>
                  {listening
                    ? 'Listening…'
                    : 'Ask me anything: prices, your Circles, who has paid, or just a random question. Tap the 8 to talk.'}
                </Muted>
              </Reveal>
            </View>
          ) : (
            chat.map((m, i) => {
              const key = `${m.role}-${m.at ?? 0}-${i}`
              const isNew = (m.at ?? 0) > mountedAt.current
              return m.role === 'user' ? (
                <Animated.View
                  key={key}
                  entering={isNew ? FadeIn.duration(200) : undefined}
                  style={{ alignSelf: 'flex-end', maxWidth: '85%' }}
                >
                  <View style={[ask.bubble, ask.userBubble]}>
                    <Text style={{ color: colors.onAccent, fontSize: 15, lineHeight: 21 }}>{m.content}</Text>
                  </View>
                </Animated.View>
              ) : (
                <Animated.View key={key} entering={isNew ? FadeIn.duration(220) : undefined} style={ask.answer}>
                  {m.offline ? <Text style={ask.offline}>Offline</Text> : null}
                  {m.content
                    .split(/\n+/)
                    .filter((para) => para.trim())
                    .map((para, j) => (
                      <TypingText key={j} text={para} animate={m.at === freshAt} style={ask.answerText} />
                    ))}
                  {m.card && m.card.intent.type === 'navigate' ? (
                    <OpenCardView card={m.card} onOpen={() => openCard(m)} />
                  ) : m.card ? (
                    <ActionCardView
                      card={m.card}
                      onConfirm={() => runCard(m)}
                      onCancel={() => setCard(m.at, { state: 'cancelled' })}
                      onOpen={openPlace}
                    />
                  ) : null}
                  {m.coingecko ? (
                    <Text
                      accessibilityRole="link"
                      style={[styles.attribution, { fontSize: 11 }]}
                      onPress={() => Linking.openURL(COINGECKO_ATTRIBUTION.url)}
                    >
                      {COINGECKO_ATTRIBUTION.text}
                    </Text>
                  ) : null}
                </Animated.View>
              )
            })
          )}
          {partial && listening && !busy ? (
            <View style={{ alignSelf: 'flex-end', maxWidth: '85%' }}>
              <View style={[ask.bubble, { backgroundColor: colors.accentSoft }]}>
                <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 21 }}>{partial}…</Text>
              </View>
            </View>
          ) : null}
          {busy ? (
            <View key="thinking" style={ask.thinking}>
              <AnimatedTeza8Logo size={22} background={false} loopMs={2500} phase={0.5} />
              <Muted>Thinking…</Muted>
            </View>
          ) : null}
        </ScrollView>

        {/* Input bar, pinned above the keyboard (the tab bar hides while typing) */}
        <View style={ask.inputBar}>
          {!busy && !listening && chips.length ? (
            <View style={ask.chipRow}>
              {chips.map((c, i) => (
                <Animated.View key={`${c.label}-${chat.length}`} entering={FadeInUp.delay(i * 50).duration(220)}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={c.label}
                    onPress={() => askChip(c)}
                    style={({ pressed }) => [ask.chip, pressed && { opacity: 0.75, transform: [{ scale: 0.97 }] }]}
                  >
                    <Text style={ask.chipText} numberOfLines={1}>
                      {c.label}
                    </Text>
                  </Pressable>
                </Animated.View>
              ))}
            </View>
          ) : null}
          <View
            style={[ask.inputWrap, listening && { borderColor: BRAND.blue }, busy && { borderColor: BRAND.violet }]}
          >
            <TextInput
              value={typed}
              onChangeText={setTyped}
              placeholder={listening ? 'Listening…' : 'Type a question'}
              onSubmitEditing={send}
              returnKeyType="send"
              accessibilityLabel="Message"
              style={{ flex: 1, color: colors.text, fontSize: 15, paddingVertical: 10 }}
            />
            {typed.trim() ? (
              <IconButton name="send" label="Send" active disabled={busy} onPress={send} />
            ) : (
              <IconButton
                name={listening ? 'stop' : 'mic'}
                label={listening ? 'Stop listening' : 'Speak'}
                active={listening}
                onPress={toggleMic}
              />
            )}
          </View>
          {!keyboard ? <Attribution /> : null}
        </View>
      </View>
    </SafeAreaView>
  )
}

/** Types a reply out a few words at a time (only the newest reply; the rest show at once). */
function TypingText({ text, animate, style }: { text: string; animate: boolean; style: TextStyle }) {
  const parts = text.split(/(\s+)/)
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!animate) return
    let i = 0
    const t = setInterval(() => {
      i += 3
      setN(i)
      if (i >= parts.length) clearInterval(t)
    }, 32)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart only when the text or mode changes
  }, [animate, text])
  return <Text style={style}>{animate ? parts.slice(0, n).join('') : text}</Text>
}

/** An explicit "open X" request: a button the user taps. Ask never opens a screen on its own. */
function OpenCardView({ card, onOpen }: { card: ActionCard; onOpen: () => void }) {
  if (card.intent.type !== 'navigate') return null
  const label = card.note ?? ASK_SCREEN_LABELS[card.intent.screen] ?? 'it'
  if (card.state === 'failed') return <Muted style={{ color: colors.red }}>{card.note}</Muted>
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${label}`}
      onPress={onOpen}
      style={({ pressed }) => [ask.cardBtn, ask.openBtn, pressed && { opacity: 0.85 }]}
    >
      <Text style={{ color: colors.onAccent, fontFamily: fonts.semibold, fontSize: 14 }}>Open {label}</Text>
    </Pressable>
  )
}

/** An action Ask lined up: what will happen, then Confirm / Cancel. Money actions say so. */
function ActionCardView({
  card,
  onConfirm,
  onCancel,
  onOpen,
}: {
  card: ActionCard
  onConfirm: () => void
  onCancel: () => void
  onOpen: (link: string) => void
}) {
  const t = actionCardText(card.intent)
  if (!t) return null
  const pending = card.state === 'pending'
  const tint =
    card.state === 'failed' ? colors.red : card.state === 'done' ? BRAND.green : t.money ? BRAND.blue : BRAND.violet
  return (
    <Animated.View entering={FadeInUp.delay(200).springify().damping(15)} style={[ask.card, { borderColor: tint }]}>
      <Row style={{ justifyContent: 'flex-start', gap: 8 }}>
        <View style={[ask.statusDot, { backgroundColor: tint }]} />
        <Text style={{ flex: 1, fontSize: 14, fontFamily: fonts.semibold }}>{t.title}</Text>
      </Row>
      <Muted>{t.detail}</Muted>
      {card.state === 'running' ? (
        <Row style={{ justifyContent: 'flex-start', gap: 8 }}>
          <ActivityIndicator color={BRAND.blue} size="small" />
          <Muted>{card.note ?? 'Working on it…'}</Muted>
        </Row>
      ) : null}
      {card.state === 'done' || card.state === 'failed' || card.state === 'cancelled' ? (
        <Muted style={{ color: card.state === 'failed' ? colors.red : colors.text }}>
          {card.state === 'cancelled' ? 'Cancelled. Nothing happened.' : card.note}
        </Muted>
      ) : null}
      {card.state === 'done' && card.link ? (
        <Text style={{ color: BRAND.blue, fontSize: 14 }} onPress={() => onOpen(card.link!)}>
          Open
        </Text>
      ) : null}
      {pending ? (
        <Row style={{ gap: space.sm }}>
          <Pressable
            accessibilityRole="button"
            onPress={onConfirm}
            style={({ pressed }) => [ask.cardBtn, { backgroundColor: tint }, pressed && { opacity: 0.85 }]}
          >
            <Text style={{ color: colors.onAccent, fontFamily: fonts.semibold, fontSize: 14 }}>
              {card.intent.type === 'pay_circle' || card.intent.type === 'send' ? 'Continue' : 'Confirm'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onCancel}
            style={({ pressed }) => [ask.cardBtn, ask.cardGhost, pressed && { opacity: 0.85 }]}
          >
            <Text style={{ fontFamily: fonts.medium, fontSize: 14 }}>Cancel</Text>
          </Pressable>
        </Row>
      ) : null}
    </Animated.View>
  )
}

const ask = StyleSheet.create({
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingBottom: space.sm },
  chip: {
    maxWidth: '100%',
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipText: { fontSize: 13, color: BRAND.offWhite, fontFamily: fonts.medium },
  card: {
    gap: 8,
    marginTop: 4,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    backgroundColor: colors.bg,
  },
  cardBtn: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: radius.md },
  openBtn: { flex: 0, alignSelf: 'flex-start', paddingHorizontal: space.lg, backgroundColor: BRAND.violet },
  cardGhost: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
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
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  hello: { fontSize: 22, lineHeight: 28, fontFamily: fonts.semibold, color: colors.text, textAlign: 'center' },
  bubble: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: radius.lg },
  userBubble: { backgroundColor: colors.accent, borderBottomRightRadius: 4 },
  answer: {
    alignSelf: 'stretch',
    gap: 8,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  answerText: { color: colors.text, fontSize: 15, lineHeight: 22, fontFamily: fonts.regular },
  offline: {
    alignSelf: 'flex-start',
    fontSize: 10,
    color: colors.amber,
    fontFamily: fonts.medium,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.pill,
    backgroundColor: '#2A2214',
  },
  thinking: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingRight: space.md,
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
    borderWidth: 1,
    borderColor: colors.border,
    paddingLeft: space.md,
    paddingRight: 6,
    paddingVertical: 4,
  },
})
