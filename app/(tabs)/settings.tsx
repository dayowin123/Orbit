import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, Linking, Pressable, Switch, View } from 'react-native'
import { Attribution, Body, Button, Card, Field, H1, H2, Muted, Row, Screen } from '@/components/ui'
import { Avatar } from '@/components/avatar'
import { Icon } from '@/components/icon'
import { ConnectCard } from '@/components/connect-card'
import { colors, space } from '@/constants/theme'
import { useSettings } from '@/components/settings-provider'
import { tokensFor } from '@/lib/tokens'
import { DEFAULT_PROXY_URL } from '@/lib/config'
import { MAX_NAME_LENGTH } from '@/lib/settings'
import { shortAddress } from '@/lib/address'
import { refreshWidget } from '@/widget/update'
import { checkNewPayments } from '@/services/background'
import { requestPinWidget } from '@/widget/pin'
import { clearChat } from '@/services/storage'
import { stopSpeaking } from '@/services/tts'
import { useProfile } from '@/services/profile'
import { resetWalletConnection } from '@/services/wallet'

export default function SettingsScreen() {
  const { settings } = useSettings()
  return <SettingsBody key={`${settings.proxyUrl}|${settings.name}`} />
}

function SettingsBody() {
  const router = useRouter()
  const { settings, update } = useSettings()
  const profile = useProfile()
  const { account, disconnect } = useMobileWallet()
  const [proxy, setProxy] = useState(settings.proxyUrl)
  const [name, setName] = useState(settings.name)
  const [testing, setTesting] = useState(false)
  const address = account?.publicKey.toBase58() ?? null

  const testProxy = async () => {
    setTesting(true)
    try {
      const base = proxy.trim().replace(/\/+$/, '')
      const res = await fetch(`${base}/api/v3/ping`)
      const body = await res.json().catch(() => ({}))
      Alert.alert(
        res.ok ? 'Proxy OK' : 'Proxy error',
        res.ok ? 'CoinGecko is reachable through your proxy.' : (body.error ?? `HTTP ${res.status}`),
      )
    } catch (e) {
      Alert.alert('Proxy unreachable', e instanceof Error ? e.message : String(e))
    } finally {
      setTesting(false)
    }
  }

  const resetWallet = () =>
    Alert.alert(
      'Reset wallet connection?',
      'Orbit forgets the saved wallet authorization on this phone. Your wallet and funds are not touched. Connect again afterwards.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () => resetWalletConnection(disconnect).then(() => Alert.alert('Done', 'Wallet connection reset.')),
        },
      ],
    )

  return (
    <Screen>
      <H1>Settings</H1>

      <Pressable accessibilityRole="button" accessibilityLabel="Open profile" onPress={() => router.push('/profile')}>
        <Card>
          <Row>
            <Row style={{ justifyContent: 'flex-start', gap: space.md, flex: 1 }}>
              <Avatar id={profile.avatar} size={44} />
              <View style={{ flex: 1 }}>
                <Body style={{ fontWeight: '600' }}>{profile.name || 'Add your name'}</Body>
                <Muted>Profile and avatar</Muted>
              </View>
            </Row>
            <Icon name="chevronRight" size={18} color={colors.muted} />
          </Row>
        </Card>
      </Pressable>

      <Card>
        <Field
          label="Name"
          value={name}
          onChangeText={setName}
          placeholder="What should we call you?"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={MAX_NAME_LENGTH + 1}
        />
        <Button
          title="Save name"
          variant="secondary"
          disabled={name.trim() === settings.name}
          onPress={() => profile.setName(name)}
        />
      </Card>

      <Card>
        <H2>Wallet</H2>
        {address ? (
          <>
            <Row>
              <Muted>Connected</Muted>
              <Body>{shortAddress(address, 6)}</Body>
            </Row>
            <Muted>
              Solana mainnet. Circles can be paid in{' '}
              {tokensFor()
                .map((t) => t.symbol)
                .join(', ')}
              .
            </Muted>
            <Button
              title="Disconnect"
              variant="secondary"
              icon="logout"
              onPress={() => resetWalletConnection(disconnect)}
            />
          </>
        ) : (
          <Muted>No wallet connected.</Muted>
        )}
        <Button title="Reset wallet connection" variant="danger" icon="refresh" onPress={resetWallet} />
        <Muted>
          Use Reset if your wallet keeps failing to connect: Orbit clears its saved authorization and starts fresh.
        </Muted>
      </Card>
      {!address ? <ConnectCard /> : null}

      <Card>
        <H2>Price proxy</H2>
        <Muted>
          Orbit never ships a CoinGecko key. Prices come through a small proxy you host for free (see README).
        </Muted>
        <Field
          label="Proxy URL"
          value={proxy}
          onChangeText={setProxy}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />
        <Row style={{ gap: space.sm }}>
          <Button
            title="Save"
            onPress={() => update({ proxyUrl: proxy.trim() || DEFAULT_PROXY_URL })}
            style={{ flex: 1 }}
          />
          <Button title="Test" variant="secondary" loading={testing} onPress={testProxy} style={{ flex: 1 }} />
        </Row>
      </Card>

      <Card>
        <Row>
          <View style={{ flex: 1 }}>
            <H2>Circle reminders</H2>
            <Muted>Payment due tomorrow, your turn to collect, and member paid. All local, no push server.</Muted>
          </View>
          <Switch
            value={settings.notifications}
            onValueChange={(v) => update({ notifications: v })}
            trackColor={{ true: colors.accent, false: colors.border }}
          />
        </Row>
        <Button
          title="Check Circle payments now"
          variant="secondary"
          onPress={async () => {
            const n = await checkNewPayments().catch(() => 0)
            Alert.alert('Done', n ? `${n} new payment(s) found.` : 'No new payments.')
          }}
        />
      </Card>

      <Card>
        <Row>
          <View style={{ flex: 1 }}>
            <H2>Spoken replies</H2>
            <Muted>
              Ask reads its answers aloud in a natural voice from the Orbit proxy. You always get the text too.
            </Muted>
          </View>
          <Switch
            value={settings.voiceReplies}
            onValueChange={(v) => {
              if (!v) stopSpeaking()
              update({ voiceReplies: v })
            }}
            trackColor={{ true: colors.accent, false: colors.border }}
          />
        </Row>
        <Button
          title="Clear Ask history"
          variant="secondary"
          onPress={() =>
            clearChat()
              .then(() => Alert.alert('Cleared', 'Ask forgot this conversation.'))
              .catch(() => {})
          }
        />
      </Card>

      <Card>
        <H2>Home-screen widget</H2>
        <Muted>
          Long-press your home screen, then Widgets, then Orbit. Shows the SKR price with its 7-day chart, your wallet
          balance and your Circle&apos;s progress.
        </Muted>
        <Row style={{ gap: space.sm }}>
          <Button
            title="Add widget"
            variant="secondary"
            style={{ flex: 1 }}
            onPress={() =>
              requestPinWidget().catch(() =>
                Alert.alert('Add it from your launcher', 'Long-press the home screen, then Widgets, then Orbit.'),
              )
            }
          />
          <Button
            title="Refresh"
            variant="secondary"
            style={{ flex: 1 }}
            onPress={() => refreshWidget().then(() => Alert.alert('Widget updated'))}
          />
        </Row>
      </Card>

      <Card>
        <H2>Privacy</H2>
        <Body style={{ color: colors.muted }}>
          Orbit stores only public data on this phone: settings, your name and avatar, Circles, wallet addresses and the
          names you give them. Keys stay in your wallet.
        </Body>
        <Muted onPress={() => Linking.openURL('https://github.com/dayowin123/Orbit')}>Source code on GitHub</Muted>
      </Card>
      <Attribution onchain />
    </Screen>
  )
}
