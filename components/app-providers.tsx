import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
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
import { networkConfig, NetworkId } from '@/lib/config'
import { LEGACY_WALLET_KEYS } from '@/lib/settings'
import { connectionConfig } from '@/services/solana'
import { saveWalletAddress } from '@/services/storage'

/**
 * MWA app identity (same shape as the Solana Mobile Expo template): `uri` is an absolute https URL
 * and `icon` a path relative to it, which resolves to
 * https://github.com/dayowin123/Orbit/raw/main/assets/images/icon.png. Wallets show this name/icon
 * on the approval sheet; Phantom keys its "connected apps" list by the uri.
 */
export const APP_IDENTITY = {
  name: 'Orbit',
  uri: 'https://github.com/dayowin123/Orbit',
  icon: 'Orbit/raw/main/assets/images/icon.png',
}

/**
 * Saved wallet authorization (auth token + accounts), one per network: a token the wallet issued
 * for mainnet is never replayed on devnet and the other way round. The mainnet key is unchanged
 * from the mainnet-only build, so switching to this build keeps the connection. Keys of builds
 * before that are deleted on start (see LEGACY_WALLET_KEYS).
 */
export const WALLET_AUTH_KEYS: Record<NetworkId, string> = {
  mainnet: 'orbit.mwa.auth.mainnet.v2',
  devnet: 'orbit.mwa.auth.devnet.v2',
}
export const WALLET_AUTH_KEY = WALLET_AUTH_KEYS.mainnet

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

function makeWalletCache(key: string): WalletAuthorizationCache {
  return {
    async get() {
      const raw = await AsyncStorage.getItem(key)
      if (!raw) return undefined
      try {
        const auth = JSON.parse(raw, revive) as WalletAuthorization
        // A malformed record is worse than none: drop it and start a fresh connect.
        if (!auth?.authToken || !auth.selectedAccount?.publicKey) throw new Error('bad auth record')
        return auth
      } catch {
        await AsyncStorage.removeItem(key)
        return undefined
      }
    },
    async set(value: WalletAuthorization | undefined) {
      if (value) await AsyncStorage.setItem(key, JSON.stringify(value))
      else await AsyncStorage.removeItem(key)
    },
    async clear() {
      await AsyncStorage.removeItem(key)
    },
  }
}

const walletCaches: Record<NetworkId, WalletAuthorizationCache> = {
  mainnet: makeWalletCache(WALLET_AUTH_KEYS.mainnet),
  devnet: makeWalletCache(WALLET_AUTH_KEYS.devnet),
}

/** Forgets the saved wallet connection on this phone (used by Settings > Reset and after auth failures). */
export async function clearWalletAuthorization() {
  await AsyncStorage.multiRemove([...Object.values(WALLET_AUTH_KEYS), ...LEGACY_WALLET_KEYS]).catch(() => {})
}

export const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } })

// Remove authorization records written by older builds (before per-network v2 keys).
AsyncStorage.multiRemove(LEGACY_WALLET_KEYS).catch(() => {})

export function AppProviders({ children }: PropsWithChildren) {
  return (
    <QueryClientProvider client={queryClient}>
      <SettingsProvider>
        <WalletLayer>{children}</WalletLayer>
      </SettingsProvider>
    </QueryClientProvider>
  )
}

/**
 * Mobile Wallet Adapter for the network in Settings (solana:mainnet or solana:devnet, with that
 * network's RPC and saved authorization). Keyed by network: switching rebuilds the wallet store,
 * so nothing from one network leaks into the other. Waits for settings so it never starts on the
 * wrong network.
 */
function WalletLayer({ children }: PropsWithChildren) {
  const { settings, ready } = useSettings()
  const network = settings.network
  if (!ready) return null
  return (
    <MobileWalletProvider
      key={network}
      chain={networkConfig(network).chain}
      endpoint={networkConfig(network).rpcUrls[0]}
      commitmentOrConfig={connectionConfig(network)}
      identity={APP_IDENTITY}
      cache={walletCaches[network]}
    >
      <WalletSync />
      <CircleSyncer />
      {children}
    </MobileWalletProvider>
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
 * Keeps Circles in step with the other members' phones: on connect, when Orbit comes to the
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
