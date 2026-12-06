import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { useState } from 'react'
import { Button, Card, ErrorText, H2, Muted } from './ui'

export function ConnectCard({ message }: { message?: string }) {
  const { connect } = useMobileWallet()
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Card>
      <H2>Connect your wallet</H2>
      <Muted>
        {message ?? 'Orbit uses Mobile Wallet Adapter. Your keys stay in your wallet app (Seed Vault on Seeker).'}
      </Muted>
      <Button
        title="Connect wallet"
        loading={busy}
        onPress={async () => {
          setBusy(true)
          setError(null)
          try {
            await connect()
          } catch (e) {
            setError(e)
          } finally {
            setBusy(false)
          }
        }}
      />
      <ErrorText error={error} />
    </Card>
  )
}
