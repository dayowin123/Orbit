import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PropsWithChildren, useEffect, useMemo } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { PublicKey } from '@solana/web3.js'
import {
  MobileWalletProvider,
  useMobileWallet,
  WalletAuthorization,
  WalletAuthorizationCache,
} from '@wallet-ui/react-native-web3js'
import { SettingsProvider, useSettings } from '@/components/settings-provider'
import { NETWORKS, NetworkId } from '@/lib/config'
import { saveWalletAddress } from '@/services/storage'

/**
 * MWA app identity. `uri` must be an absolute https URL and `icon` a path relative to it;
 * this resolves to https://github.com/dayowin123/Orbit/raw/main/assets/images/icon.png
 * (the old "favicon.png" resolved to a 404).
 */
export const APP_IDENTITY = {
  name: 'Orbit',
  uri: 'https://github.com/dayowin123/Orbit',
  icon: 'Orbit/raw/main/assets/images/icon.png',
}

/**
 * One authorization cache per network. The library default shares one cache for every chain,
 * so after switching Devnet <-> Mainnet the wallet was sent an auth token issued for the other
 * network, which wallets can reject or ignore.
 */
function createChainCache(network: NetworkId): WalletAuthorizationCache {
  const key = `orbit.mwa.auth.${network}.v1`
  return {
    async get() {
      const raw = await AsyncStorage.getItem(key)
      if (!raw) return undefined
      try {
        return JSON.parse(raw, (k, v) =>
          k === 'publicKey' && typeof v === 'string' ? new PublicKey(v) : v,
        ) as WalletAuthorization
      } catch {
        return undefined
      }
    },
    async set(value: WalletAuthorization | undefined) {
      await AsyncStorage.setItem(key, JSON.stringify(value))
    },
    async clear() {
      await AsyncStorage.removeItem(key)
    },
  }
}
export const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } })

export function AppProviders({ children }: PropsWithChildren) {
  return (
    <QueryClientProvider client={queryClient}>
      <SettingsProvider>
        <SolanaProvider>
          <WalletSync />
          {children}
        </SolanaProvider>
      </SettingsProvider>
    </QueryClientProvider>
  )
}

function SolanaProvider({ children }: PropsWithChildren) {
  const { settings } = useSettings()
  const net = NETWORKS[settings.network]
  const cache = useMemo(() => createChainCache(settings.network), [settings.network])
  // key forces a fresh MWA context (and connection) when the network changes
  return (
    <MobileWalletProvider key={net.chain} chain={net.chain} endpoint={net.rpcUrl} identity={APP_IDENTITY} cache={cache}>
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
