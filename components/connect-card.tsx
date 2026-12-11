import { View } from 'react-native'
import { Button, Card, ErrorCard, H2, Muted } from './ui'
import { Icon } from './icon'
import { colors, space } from '@/constants/theme'
import { useWalletConnect } from '@/services/wallet'
import { POWER_SAVING_HINT } from '@/lib/wallet-errors'

/** Connect prompt with a clear error state, Retry, and a reset for a stuck saved connection. */
export function ConnectCard({ message }: { message?: string }) {
  const { connect, reset, busy, problem } = useWalletConnect()
  if (problem && !busy)
    return (
      <ErrorCard
        title={problem.title}
        message={problem.message}
        onRetry={connect}
        secondary={problem.cancelled ? undefined : { label: 'Reset connection', onPress: reset }}
      />
    )
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Icon name="wallet" size={20} color={colors.accent} />
        <H2>Connect your wallet</H2>
      </View>
      <Muted>
        {message ??
          'Teza8 uses Mobile Wallet Adapter on Solana mainnet. Your keys stay in your wallet app (Phantom, Solflare, Seed Vault).'}
      </Muted>
      <Button title={busy ? 'Waiting for your wallet…' : 'Connect wallet'} loading={busy} onPress={connect} />
      <Muted style={{ fontSize: 12 }}>{POWER_SAVING_HINT}</Muted>
    </Card>
  )
}
