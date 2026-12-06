import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { useState } from 'react'
import { useSettings } from './settings-provider'
import { Button, Card, ErrorText, H2, Muted } from './ui'
import { NETWORKS } from '@/lib/config'
import { CONNECT_TIMEOUT_MS, networkGuidance, walletErrorMessage, withTimeout } from '@/lib/wallet-errors'

export function ConnectCard({ message }: { message?: string }) {
  const { connect } = useMobileWallet()
  const { settings } = useSettings()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Card>
      <H2>Connect your wallet</H2>
      <Muted>
        {message ?? 'Orbit uses Mobile Wallet Adapter. Your keys stay in your wallet app (Seed Vault on Seeker).'}
      </Muted>
      <Muted>
        Network: {NETWORKS[settings.network].label}. {settings.network === 'devnet' ? networkGuidance('devnet') : ''}
      </Muted>
      <Button
        title="Connect wallet"
        loading={busy}
        onPress={async () => {
          setBusy(true)
          setError(null)
          try {
            await withTimeout(connect(), CONNECT_TIMEOUT_MS, 'connect')
          } catch (e) {
            setError(walletErrorMessage(e, settings.network, 'connect'))
          } finally {
            setBusy(false)
          }
        }}
      />
      <ErrorText error={error} />
    </Card>
  )
}
