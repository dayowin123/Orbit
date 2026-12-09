import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import Constants from 'expo-constants'
import * as Clipboard from 'expo-clipboard'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, Linking, Switch, View } from 'react-native'
import { Attribution, Button, Field, ListRow, ListSection, Muted, Row, Screen, ScreenHeader } from '@/components/ui'
import { Icon } from '@/components/icon'
import { Avatar } from '@/components/avatar'
import { ConnectCard } from '@/components/connect-card'
import { colors, space } from '@/constants/theme'
import { useSettings } from '@/components/settings-provider'
import { tokensFor } from '@/lib/tokens'
import { DEFAULT_PROXY_URL, networkLabel, NetworkId } from '@/lib/config'
import { Settings, WIDGET_COINS, widgetCoinOf } from '@/lib/settings'
import { queryClient } from '@/components/app-providers'
import { shortAddress } from '@/lib/address'
import { refreshWidget } from '@/widget/update'
import { checkNewPayments } from '@/services/background'
import { requestPinWidget } from '@/widget/pin'
import { clearChat } from '@/services/storage'
import { stopSpeaking } from '@/services/tts'
import { useProfile } from '@/services/profile'
import { resetWalletConnection } from '@/services/wallet'

const REPO_URL = 'https://github.com/dayowin123/Orbit'
const COINGECKO_URL = 'https://www.coingecko.com/en/api'

export default function SettingsScreen() {
  const { settings } = useSettings()
  return <SettingsBody key={settings.proxyUrl} />
}

function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Switch
      value={value}
      onValueChange={onChange}
      trackColor={{ true: colors.accent, false: colors.border }}
      thumbColor="#FFFFFF"
    />
  )
}

function SettingsBody() {
  const router = useRouter()
  const { settings, update } = useSettings()
  const profile = useProfile()
  const { account, disconnect } = useMobileWallet()
  const [proxy, setProxy] = useState(settings.proxyUrl)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [testing, setTesting] = useState(false)
  const [checking, setChecking] = useState(false)
  const [showCoins, setShowCoins] = useState(false)
  const address = account?.publicKey.toBase58() ?? null
  const version = Constants.expoConfig?.version ?? '1.0.0'
  const customProxy = settings.proxyUrl.replace(/\/+$/, '') !== DEFAULT_PROXY_URL.replace(/\/+$/, '')

  const testProxy = async () => {
    setTesting(true)
    try {
      const base = proxy.trim().replace(/\/+$/, '')
      const res = await fetch(`${base}/api/v3/ping`)
      const body = await res.json().catch(() => ({}))
      Alert.alert(
        res.ok ? 'Connection OK' : 'Proxy error',
        res.ok ? 'CoinGecko is reachable through this proxy.' : (body.error ?? `HTTP ${res.status}`),
      )
    } catch (e) {
      Alert.alert('Proxy unreachable', e instanceof Error ? e.message : String(e))
    } finally {
      setTesting(false)
    }
  }

  const confirmDisconnect = () =>
    Alert.alert('Disconnect wallet?', 'Orbit forgets this wallet on this phone. Your funds are not touched.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Disconnect', style: 'destructive', onPress: () => resetWalletConnection(disconnect) },
    ])

  const resetWallet = () =>
    Alert.alert(
      'Reset wallet connection?',
      'Use this if your wallet keeps failing to connect. Orbit clears its saved authorization on this phone; your wallet and funds are not touched. If the approval still never appears, force stop Phantom in Settings > Apps, then connect again.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () => resetWalletConnection(disconnect).then(() => Alert.alert('Done', 'Wallet connection reset.')),
        },
      ],
    )

  /** Saves a widget setting, then redraws the widget from the saved values. */
  const setWidget = async (patch: Partial<Settings>) => {
    await update(patch)
    refreshWidget().catch(() => {})
  }

  const switchNetwork = () => {
    const toTest = settings.network !== 'devnet'
    const next: NetworkId = toTest ? 'devnet' : 'mainnet'
    Alert.alert(
      toTest ? 'Switch to the Test network?' : 'Switch to the Main network?',
      toTest
        ? 'Test uses Solana devnet and free test SOL. Turn on Testnet Mode in Phantom (Settings > Developer Settings) and pick Solana Devnet. Nothing on Test has real value. Circles you make on Test stay on Test; prediction rounds are Main only.'
        : 'Main is Solana mainnet: real money. Turn Testnet Mode off in Phantom before you connect or pay.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: toTest ? 'Use Test' : 'Use Main',
          onPress: async () => {
            await update({ network: next })
            // Balances, payments and prediction data of the other network must not linger.
            for (const key of ['portfolio', 'payments', 'pred-rounds', 'genesis', 'quote'])
              queryClient.removeQueries({ queryKey: [key] })
            refreshWidget().catch(() => {})
          },
        },
      ],
    )
  }

  const checkPayments = async () => {
    setChecking(true)
    const n = await checkNewPayments().catch(() => 0)
    setChecking(false)
    Alert.alert('Circle payments', n ? `${n} new payment${n === 1 ? '' : 's'} found.` : 'You are up to date.')
  }

  return (
    <Screen>
      <ScreenHeader title="Settings" />

      <ListSection>
        <ListRow
          leading={<Avatar id={profile.avatar} size={44} />}
          title={profile.name || 'Add your name'}
          subtitle={address ? shortAddress(address, 6) : 'Name, avatar and wallet'}
          onPress={() => router.push('/profile')}
        />
      </ListSection>

      <ListSection
        title="Wallet"
        footer={`Solana ${settings.network === 'devnet' ? 'devnet (Test network, no real value)' : 'mainnet'}. Circles can be paid in ${tokensFor(
          settings.network,
        )
          .map((t) => t.symbol)
          .join(', ')}.`}
      >
        <ListRow
          icon="wallet"
          title={address ? 'Connected' : 'Not connected'}
          value={address ? shortAddress(address, 4) : undefined}
          tint={address ? colors.green : colors.muted}
          onPress={
            address
              ? () => Clipboard.setStringAsync(address).then(() => Alert.alert('Copied', 'Wallet address copied'))
              : undefined
          }
          chevron={false}
        />
        {address ? <ListRow icon="logout" title="Disconnect" onPress={confirmDisconnect} chevron={false} /> : null}
        <ListRow
          icon="refresh"
          title="Reset wallet connection"
          subtitle="Fixes a wallet that will not connect"
          destructive
          onPress={resetWallet}
          chevron={false}
        />
      </ListSection>
      {!address ? <ConnectCard /> : null}

      <ListSection title="Notifications">
        <ListRow
          icon="bell"
          title="Circle reminders"
          subtitle="Payment due, your payout turn, members paid"
          right={<Toggle value={settings.notifications} onChange={(v) => update({ notifications: v })} />}
        />
        <ListRow icon="check" title="Check payments now" loading={checking} onPress={checkPayments} />
      </ListSection>

      <ListSection title="Ask Orbit">
        <ListRow
          icon="volume"
          title="Spoken replies"
          subtitle="Read answers aloud. Text is always shown."
          right={
            <Toggle
              value={settings.voiceReplies}
              onChange={(v) => {
                if (!v) stopSpeaking()
                update({ voiceReplies: v })
              }}
            />
          }
        />
        <ListRow
          icon="trash"
          title="Clear conversation"
          onPress={() =>
            Alert.alert('Clear conversation?', 'Ask forgets this chat on this phone.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Clear',
                style: 'destructive',
                onPress: () => clearChat().catch(() => {}),
              },
            ])
          }
          chevron={false}
        />
      </ListSection>

      <ListSection
        title="Home screen"
        footer="Resize the widget from 2x1 to 4x3. Small shows the price, medium adds the 7-day chart, large adds the tiles below."
      >
        <ListRow
          icon="grid"
          title="Add widget"
          onPress={() =>
            requestPinWidget().catch(() =>
              Alert.alert('Add it from your launcher', 'Long-press the home screen, then Widgets, then Orbit.'),
            )
          }
        />
        <ListRow
          icon="discover"
          title="Coin"
          value={widgetCoinOf(settings.widgetCoin).symbol}
          onPress={() => setShowCoins((v) => !v)}
          chevron
        />
        {showCoins
          ? WIDGET_COINS.map((c) => (
              <ListRow
                key={c.id}
                title={`${c.symbol} · ${c.name}`}
                right={c.id === settings.widgetCoin ? <Icon name="check" size={18} color={colors.accent} /> : undefined}
                onPress={() => {
                  setShowCoins(false)
                  setWidget({ widgetCoin: c.id })
                }}
                chevron={false}
              />
            ))
          : null}
        <ListRow
          icon="wallet"
          title="Show balance"
          subtitle="Large widget"
          right={<Toggle value={settings.widgetShowBalance} onChange={(v) => setWidget({ widgetShowBalance: v })} />}
        />
        <ListRow
          icon="circles"
          title="Show Circle"
          subtitle="Large widget"
          right={<Toggle value={settings.widgetShowCircle} onChange={(v) => setWidget({ widgetShowCircle: v })} />}
        />
        <ListRow
          icon="refresh"
          title="Refresh widget"
          onPress={() => refreshWidget().then(() => Alert.alert('Widget updated'))}
          chevron={false}
        />
      </ListSection>

      <ListSection
        title="Advanced"
        footer={
          settings.network === 'devnet'
            ? 'Test network: Solana devnet with free test SOL. Nothing here has real value.'
            : undefined
        }
      >
        <ListRow
          icon="globe"
          title="Network"
          subtitle={settings.network === 'devnet' ? 'Solana devnet, free test SOL' : 'Solana mainnet, real money'}
          value={networkLabel(settings.network)}
          tint={settings.network === 'devnet' ? colors.amber : colors.accent}
          onPress={switchNetwork}
        />
        <ListRow
          icon="server"
          title="Price data source"
          subtitle="CoinGecko through the Orbit proxy. No key on this phone."
          value={customProxy ? 'Custom' : 'Default'}
          onPress={() => setShowAdvanced((s) => !s)}
        />
      </ListSection>
      {showAdvanced ? (
        <View style={{ gap: space.sm }}>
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
          {customProxy ? (
            <Button title="Use default" variant="ghost" onPress={() => update({ proxyUrl: DEFAULT_PROXY_URL })} />
          ) : null}
        </View>
      ) : null}

      <ListSection
        title="About"
        footer="Orbit stores only public data on this phone: settings, your name and avatar, Circles and the names you give wallets. Keys stay in your wallet."
      >
        <ListRow icon="shield" title="Privacy" subtitle="No account, no tracking, keys never leave your wallet" />
        <ListRow icon="code" title="Source code" value="GitHub" onPress={() => Linking.openURL(REPO_URL)} />
        <ListRow icon="external" title="Price data by CoinGecko" onPress={() => Linking.openURL(COINGECKO_URL)} />
        <ListRow icon="info" title="Version" value={version} />
      </ListSection>

      <Muted style={{ textAlign: 'center', marginTop: space.sm }}>Orbit · Built for Solana Mobile</Muted>
      <Attribution onchain />
    </Screen>
  )
}
