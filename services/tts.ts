import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio'

/**
 * Natural voice for assistant replies: the Teza8 proxy turns text into speech with Cloudflare
 * Workers AI (Deepgram Aura) and expo-audio streams the MP3 by URL. If anything fails the reply
 * stays text only. There is deliberately no fallback to the phone's built-in robot voice.
 */
const MAX_CHARS = 600
const LOAD_TIMEOUT_MS = 15_000

let current: AudioPlayer | null = null
let modeSet = false

/** Who wants to know when a reply is being spoken (Ask's orb reacts to it). */
const speakingListeners = new Set<(on: boolean) => void>()
let speakingNow = false
function setSpeaking(on: boolean) {
  if (on === speakingNow) return
  speakingNow = on
  for (const l of speakingListeners) l(on)
}
export function onSpeakingChange(listener: (on: boolean) => void): () => void {
  speakingListeners.add(listener)
  return () => speakingListeners.delete(listener)
}

/** Text tuned for speech: no symbols the voice would read out oddly. */
export function speakable(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_#`>|]/g, '')
    .replace(/(\d)%/g, '$1 percent')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CHARS)
}

export function ttsUrl(proxyUrl: string, text: string): string {
  return `${proxyUrl.replace(/\/+$/, '')}/ai/tts?text=${encodeURIComponent(speakable(text))}`
}

export function stopSpeaking() {
  const p = current
  current = null
  setSpeaking(false)
  if (!p) return
  try {
    p.pause()
    p.remove()
  } catch {}
}

/** Plays the reply. Resolves true once audio starts, false if TTS is unavailable (caller keeps text only). */
export async function speak(proxyUrl: string, text: string): Promise<boolean> {
  stopSpeaking()
  const clean = speakable(text)
  if (!clean) return false
  try {
    if (!modeSet) {
      await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false }).catch(() => {})
      modeSet = true
    }
    const player = createAudioPlayer({ uri: ttsUrl(proxyUrl, clean) })
    current = player
    return await new Promise<boolean>((resolve) => {
      let started = false
      const timer = setTimeout(() => {
        if (!started) {
          sub.remove()
          if (current === player) stopSpeaking()
          resolve(false)
        }
      }, LOAD_TIMEOUT_MS)
      const sub = player.addListener('playbackStatusUpdate', (s) => {
        if (s.error) {
          clearTimeout(timer)
          sub.remove()
          if (current === player) stopSpeaking()
          resolve(started)
          return
        }
        if (!started && s.isLoaded) {
          started = true
          clearTimeout(timer)
          setSpeaking(true)
          resolve(true)
        }
        if (s.didJustFinish) {
          sub.remove()
          if (current === player) stopSpeaking()
        }
      })
      player.play()
    })
  } catch {
    stopSpeaking()
    return false
  }
}
