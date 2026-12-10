import { useQuery } from '@tanstack/react-query'
import { useFocusEffect } from 'expo-router'
import { RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { AppState, AppStateStatus, Dimensions } from 'react-native'
import {
  coinbaseCandlesUrl,
  coinbaseTickerUrl,
  hasLiveFeed,
  krakenTickerUrl,
  LIVE_BACKOFF_MS,
  LIVE_BUFFER,
  LIVE_FAILS_BEFORE_BACKOFF,
  LIVE_FEEDS,
  LIVE_POLL_MS,
  parseCoinbaseTicker,
  parseKrakenTicker,
  priceAtFromCandles,
  pushTick,
  Tick,
} from '@/lib/live'

/**
 * Live ticker for the animated charts. One shared poller per coin, started only while at least
 * one live chart for that coin is on screen and the app is in the foreground, stopped otherwise.
 * It calls free keyless exchange tickers (Coinbase, Kraken as fallback), never CoinGecko.
 */
type Listener = (tick: Tick | null) => void

interface Poller {
  listeners: Set<Listener>
  timer: ReturnType<typeof setTimeout> | null
  fails: number
  buffer: Tick[]
  inFlight: boolean
}

const pollers = new Map<string, Poller>()
let appActive = AppState.currentState === 'active' || AppState.currentState == null

async function fetchJson(url: string, timeoutMs = 4_000): Promise<unknown> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' }, signal: ctrl.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

async function fetchLivePrice(coinId: string): Promise<number | null> {
  const feed = LIVE_FEEDS[coinId]
  if (!feed) return null
  try {
    const p = parseCoinbaseTicker(await fetchJson(coinbaseTickerUrl(feed.coinbase)))
    if (p) return p
  } catch {}
  if (feed.kraken) {
    try {
      return parseKrakenTicker(await fetchJson(krakenTickerUrl(feed.kraken)))
    } catch {}
  }
  return null
}

function schedule(coinId: string, p: Poller, delay: number) {
  if (p.timer) clearTimeout(p.timer)
  p.timer = setTimeout(() => tick(coinId), delay)
}

async function tick(coinId: string) {
  const p = pollers.get(coinId)
  if (!p || !p.listeners.size || !appActive || p.inFlight) return
  p.inFlight = true
  const price = await fetchLivePrice(coinId).catch(() => null)
  p.inFlight = false
  if (!pollers.has(coinId) || !p.listeners.size) return
  if (price) {
    p.fails = 0
    p.buffer = pushTick(p.buffer, { t: Date.now(), v: price }, LIVE_BUFFER)
    const last = p.buffer[p.buffer.length - 1]
    p.listeners.forEach((l) => l(last))
  } else {
    p.fails += 1
    if (p.fails >= LIVE_FAILS_BEFORE_BACKOFF) p.listeners.forEach((l) => l(null))
  }
  if (appActive) schedule(coinId, p, p.fails >= LIVE_FAILS_BEFORE_BACKOFF ? LIVE_BACKOFF_MS : LIVE_POLL_MS)
}

function subscribe(coinId: string, listener: Listener): () => void {
  let p = pollers.get(coinId)
  if (!p) {
    p = { listeners: new Set(), timer: null, fails: 0, buffer: [], inFlight: false }
    pollers.set(coinId, p)
  }
  p.listeners.add(listener)
  if (p.listeners.size === 1) schedule(coinId, p, 0)
  const poller = p
  return () => {
    poller.listeners.delete(listener)
    if (!poller.listeners.size && poller.timer) {
      clearTimeout(poller.timer)
      poller.timer = null
    }
  }
}

/** The shared rolling buffer for a coin (kept in memory while the app runs). */
export const liveBuffer = (coinId: string): Tick[] => pollers.get(coinId)?.buffer ?? []

AppState.addEventListener('change', (s: AppStateStatus) => {
  const was = appActive
  appActive = s === 'active'
  if (appActive && !was) {
    pollers.forEach((p, id) => {
      if (p.listeners.size) schedule(id, p, 0)
    })
  } else if (!appActive) {
    pollers.forEach((p) => {
      if (p.timer) clearTimeout(p.timer)
      p.timer = null
    })
  }
})

/**
 * Live ticks for one coin while `active`. Returns the rolling buffer (newest last) and whether the
 * feed is failing (callers then fall back to their CoinGecko price).
 */
export function useLiveTicks(coinId: string | null, active: boolean): { ticks: Tick[]; failing: boolean } {
  const [state, setState] = useState<{ ticks: Tick[]; failing: boolean }>(() => ({
    ticks: coinId ? liveBuffer(coinId) : [],
    failing: false,
  }))
  useEffect(() => {
    if (!active || !hasLiveFeed(coinId)) return
    setState({ ticks: liveBuffer(coinId), failing: false })
    return subscribe(coinId, (t) =>
      setState(t ? { ticks: liveBuffer(coinId), failing: false } : (s) => ({ ...s, failing: true })),
    )
  }, [coinId, active])
  return state
}

/**
 * A prediction round's start price: the open of the Coinbase 1-minute candle at the round's
 * creation time. Read once per round and cached (the past does not change).
 */
export function useRoundStartPrice(coinId: string, createdAtS: number, enabled: boolean) {
  return useQuery({
    queryKey: ['round-start', coinId, createdAtS],
    queryFn: async () => {
      const feed = LIVE_FEEDS[coinId]
      if (!feed) return null
      const body = await fetchJson(coinbaseCandlesUrl(feed.coinbase, createdAtS - 180, createdAtS + 180), 6_000)
      return priceAtFromCandles(body, createdAtS)
    },
    enabled: enabled && hasLiveFeed(coinId) && createdAtS > 0,
    staleTime: Infinity,
    gcTime: 24 * 3_600_000,
    retry: 2,
  })
}

/**
 * True while the view is on screen: its screen is focused, the app is in the foreground and the
 * view overlaps the window (checked about once a second with measureInWindow, on the phone).
 */
export interface Measurable {
  measureInWindow: (cb: (x: number, y: number, width: number, height: number) => void) => void
}

export function useOnScreen(ref: RefObject<Measurable | null>, enabled = true): boolean {
  const [focused, setFocused] = useState(false)
  const [foreground, setForeground] = useState(appActive)
  const [inWindow, setInWindow] = useState(false)
  const last = useRef(false)

  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => setFocused(false)
    }, []),
  )
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setForeground(s === 'active'))
    return () => sub.remove()
  }, [])
  useEffect(() => {
    if (!enabled || !focused || !foreground) return
    const check = () =>
      ref.current?.measureInWindow((x, y, w, h) => {
        const win = Dimensions.get('window')
        const on = w > 0 && h > 0 && x + w > 0 && x < win.width && y + h > 0 && y < win.height
        if (on !== last.current) {
          last.current = on
          setInWindow(on)
        }
      })
    check()
    const t = setInterval(check, 1_000)
    return () => clearInterval(t)
  }, [ref, enabled, focused, foreground])
  return enabled && focused && foreground && inWindow
}
