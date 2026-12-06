import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PropsWithChildren, useEffect } from 'react'
import { MobileWalletProvider, useMobileWallet } from '@wallet-ui/react-native-web3js'
import { SettingsProvider, useSettings } from '@/components/settings-provider'
import { NETWORKS } from '@/lib/config'
import { saveWalletAddress } from '@/services/storage'

const identity = { name: 'Orbit', uri: 'https://github.com/dayowin123/orbit', icon: 'favicon.png' }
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
  // key forces a fresh MWA context (and connection) when the network changes
  return (
    <MobileWalletProvider key={net.chain} chain={net.chain} endpoint={net.rpcUrl} identity={identity}>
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
