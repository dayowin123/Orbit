import { focusManager, QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import { PropsWithChildren, useEffect, useMemo } from 'react'
import { AppState } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { PublicKey } from '@solana/web3.js'
import {
  MobileWalletProvider,
  useMobileWallet,
  WalletAuthorization,
  WalletAuthorizationCache,
} from '@wallet-ui/react-native-web3js'
import { SettingsProvider, useSettings } from '@/components/settings-provider'
import { resolveAvatar } from '@/lib/avatars'
import { syncCircles } from '@/services/circle-sync'
import { IDENTITY_URI, RPC_URL, SOLANA_CHAIN } from '@/lib/config'
import { LEGACY_WALLET_KEYS } from '@/lib/settings'
import { retryDelay, shouldRetry } from '@/lib/net-errors'
import { CONNECTION_CONFIG } from '@/services/solana'
import { saveWalletAddress } from '@/services/storage'

/**
 * MWA app identity. `uri` is the Teza8 Worker's https origin and `icon` a path relative to it
 * (https://orbit-coingecko-proxy.bromo981.workers.dev/icon.png, served by the Worker). The Worker
 * also serves /.well-known/assetlinks.json naming this app (package com.dayowin.teza8 and its
 * signing certificate), so wallets can verify the identity instead of showing "This app's
 * identity could not be verified". Phantom keys its connected apps by this uri.
 */
export const APP_IDENTITY = {
  name: 'Teza8',
  uri: IDENTITY_URI,
  icon: 'icon.png',
}

/**
 * Saved wallet authorization (auth token + accounts) for mainnet. The key is versioned: v2 started
 * with the mainnet-only build, so auth tokens issued to the old devnet/mainnet switcher are never
 * replayed to the wallet. Old keys are deleted on start (see LEGACY_WALLET_KEYS).
 */
export const WALLET_AUTH_KEY = 'orbit.mwa.auth.mainnet.v2'

/** Revives PublicKey fields (`publicKey` and `address`) that JSON turned into base58 strings. */
function revive(k: string, v: unknown) {
  if ((k === 'publicKey' || k === 'address') && typeof v === 'string') {
    try {
      return new PublicKey(v)
    } catch {
      return v
    }
  }
  return v
}

const walletCache: WalletAuthorizationCache = {
  async get() {
    const raw = await AsyncStorage.getItem(WALLET_AUTH_KEY)
    if (!raw) return undefined
    try {
      const auth = JSON.parse(raw, revive) as WalletAuthorization
      // A malformed record is worse than none: drop it and start a fresh connect.
      if (!auth?.authToken || !auth.selectedAccount?.publicKey) throw new Error('bad auth record')
      return auth
    } catch {
      await AsyncStorage.removeItem(WALLET_AUTH_KEY)
      return undefined
    }
  },
  async set(value: WalletAuthorization | undefined) {
    if (value) await AsyncStorage.setItem(WALLET_AUTH_KEY, JSON.stringify(value))
    else await AsyncStorage.removeItem(WALLET_AUTH_KEY)
  },
  async clear() {
    await AsyncStorage.removeItem(WALLET_AUTH_KEY)
  },
}

/** Forgets the saved wallet connection on this phone (used by Settings > Reset and after auth failures). */
export async function clearWalletAuthorization() {
  await AsyncStorage.multiRemove([WALLET_AUTH_KEY, ...LEGACY_WALLET_KEYS]).catch(() => {})
}

// Network failures retry with backoff (1 s, 2 s, 4 s, 8 s) and the last good data stays on screen.
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: shouldRetry, retryDelay, staleTime: 30_000 } },
})

// React Native has no window focus events, so React Query thought the app was always in front and kept
// every refetchInterval (prices, charts, markets) running in the background. Tie focus to AppState:
// polling pauses when Teza8 leaves the screen and refreshes once when it comes back.
focusManager.setEventListener((handleFocus) => {
  const sub = AppState.addEventListener('change', (s) => handleFocus(s === 'active'))
  return () => sub.remove()
})

// Remove authorization records written by builds that had a devnet/mainnet switch.
AsyncStorage.multiRemove(LEGACY_WALLET_KEYS).catch(() => {})

export function AppProviders({ children }: PropsWithChildren) {
  return (
    <QueryClientProvider client={queryClient}>
      <SettingsProvider>
        <MobileWalletProvider
          chain={SOLANA_CHAIN}
          endpoint={RPC_URL}
          commitmentOrConfig={CONNECTION_CONFIG}
          identity={APP_IDENTITY}
          cache={walletCache}
        >
          <WalletSync />
          <CircleSyncer />
          {children}
        </MobileWalletProvider>
      </SettingsProvider>
    </QueryClientProvider>
  )
}

/** Persists the connected public key so the widget and background task can use it. */
function WalletSync() {
  const { account } = useMobileWallet()
  const address = account?.publicKey.toBase58() ?? null
  useEffect(() => {
    if (address) saveWalletAddress(address)
  }, [address])
  return null
}

/**
 * Keeps Circles in step with the other members' phones: on connect, when Teza8 comes to the
 * front, and every 30 s while it is open. New members and "you were added" show as notifications.
 */
function CircleSyncer() {
  const { account } = useMobileWallet()
  const address = account?.publicKey.toBase58() ?? null
  const { settings } = useSettings()
  const qc = useQueryClient()
  const profile = useMemo(
    () => ({ name: settings.name, avatar: resolveAvatar(settings.avatarId, address) }),
    [settings.name, settings.avatarId, address],
  )
  useEffect(() => {
    if (!address) return
    let alive = true
    const run = () =>
      syncCircles(address, { profile })
        .then(() => {
          if (!alive) return
          qc.invalidateQueries({ queryKey: ['circles'] })
          qc.invalidateQueries({ queryKey: ['circle-meta'] })
        })
        .catch(() => {})
    run()
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') run()
    }, 30_000)
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') run()
    })
    return () => {
      alive = false
      clearInterval(timer)
      sub.remove()
    }
  }, [address, profile, qc])
  return null
}
