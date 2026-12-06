import { useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Speech from 'expo-speech'
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition'
import { Attribution, Button, Chip, Field, H1, Muted, Row, styles } from '@/components/ui'
import { colors } from '@/constants/theme'
import { useSettings } from '@/components/settings-provider'
import { useCircles, useLabels, useWalletAddress } from '@/services/hooks'
import { loadAddressBook } from '@/services/contacts'
import { HELP_TEXT, respond } from '@/services/assistant'
import { parseIntent } from '@/lib/intents'

interface Msg {
  from: 'you' | 'orbit'
  text: string
}

const SUGGESTIONS = [
  'How much is my wallet worth?',
  'Price of SOL',
  'When is my circle payout?',
  'Pay my circle in SOL',
  'Price of litecoin',
]

export default function VoiceScreen() {
  const router = useRouter()
  const address = useWalletAddress()
  const { settings } = useSettings()
  const { circles } = useCircles()
  const { labels } = useLabels()
  const [listening, setListening] = useState(false)
  const [partial, setPartial] = useState('')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState<Msg[]>([{ from: 'orbit', text: `Hi! Tap the mic and ask me something. ${HELP_TEXT}` }])
  const scroll = useRef<any>(null)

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
      add('orbit', `Mic problem (${e.error}). You can type instead.`)
  })

  useEffect(
    () => () => {
      Speech.stop()
    },
    [],
  )

  function add(from: Msg['from'], text: string) {
    setLog((l) => [...l, { from, text }])
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50)
  }

  async function handle(text: string) {
    add('you', text)
    setBusy(true)
    try {
      const addressBook = await loadAddressBook(labels)
      const reply = await respond(parseIntent(text), {
        address,
        network: settings.network,
        proxyUrl: settings.proxyUrl,
        circles,
        addressBook,
      })
      add('orbit', reply.text)
      Speech.stop()
      Speech.speak(reply.speech, { language: 'en-US' })
      if (reply.navigate) router.push(reply.navigate)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      add('orbit', `Something went wrong: ${msg}`)
      Speech.speak('Sorry, something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  async function startMic() {
    Speech.stop()
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
    if (!perm.granted) return add('orbit', 'Microphone permission is off. You can type your question below.')
    if (!ExpoSpeechRecognitionModule.isRecognitionAvailable())
      return add('orbit', 'Speech recognition is not available on this phone. Type your question below.')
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
        'circle',
        'payout',
        ...circles.map((c) => c.name),
        ...Object.values(labels),
      ],
    })
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={[styles.body, { flex: 1 }]}>
        <H1>Voice</H1>
        <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ gap: 8, paddingVertical: 8 }}>
          {log.map((m, i) => (
            <View
              key={i}
              style={{
                alignSelf: m.from === 'you' ? 'flex-end' : 'flex-start',
                backgroundColor: m.from === 'you' ? colors.accentSoft : colors.card,
                padding: 12,
                borderRadius: 14,
                maxWidth: '85%',
              }}
            >
              <Text style={{ color: colors.text, fontSize: 16 }}>{m.text}</Text>
            </View>
          ))}
          {partial ? <Muted>{partial}…</Muted> : null}
          {busy ? <Muted>Thinking…</Muted> : null}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {SUGGESTIONS.map((s) => (
            <Chip key={s} label={s} onPress={() => handle(s)} />
          ))}
        </ScrollView>
        <View style={{ alignItems: 'center' }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={listening ? 'Stop listening' : 'Start listening'}
            onPress={() => (listening ? ExpoSpeechRecognitionModule.stop() : startMic())}
            style={{
              width: 84,
              height: 84,
              borderRadius: 42,
              backgroundColor: listening ? colors.red : colors.accent,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontSize: 34 }}>{listening ? '■' : '🎙'}</Text>
          </Pressable>
        </View>
        <Row style={{ gap: 8, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field
              label="Or type"
              value={typed}
              onChangeText={setTyped}
              placeholder="send 5 usdc to Sam"
              onSubmitEditing={() => typed.trim() && (handle(typed.trim()), setTyped(''))}
              returnKeyType="send"
            />
          </View>
          <Button
            title="Ask"
            onPress={() => {
              if (!typed.trim()) return
              handle(typed.trim())
              setTyped('')
            }}
          />
        </Row>
        <Attribution />
      </View>
    </SafeAreaView>
  )
}
