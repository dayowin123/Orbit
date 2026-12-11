import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import Constants from 'expo-constants'
import * as Clipboard from 'expo-clipboard'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, Linking, Switch, View } from 'react-native'
import { Attribution, Button, Field, ListRow, ListSection, Muted, Row, Screen, ScreenHeader } from '@/components/ui'
import { Avatar } from '@/components/avatar'
import { ConnectCard } from '@/components/connect-card'
import { colors, space } from '@/constants/theme'
import { useSettings } from '@/components/settings-provider'
import { tokensFor } from '@/lib/tokens'
import { APP_NAME, APP_TAGLINE, DEFAULT_PROXY_URL } from '@/lib/config'
import { Teza8Wordmark } from '@/components/teza8-logo'
import { FocusedTeza8Logo } from '@/components/teza8-logo-animated'
import { Reveal } from '@/components/motion'
import { Settings } from '@/lib/settings'
import { shortAddress } from '@/lib/address'
import { refreshWidget } from '@/widget/update'
import { checkNewPayments } from '@/services/background'
import { requestPinWidget } from '@/widget/pin'
import { clearChat } from '@/services/storage'
import { stopSpeaking } from '@/services/tts'
import { useProfile } from '@/services/profile'
import { resetWalletConnection } from '@/services/wallet'
import { POWER_SAVING_HINT } from '@/lib/wallet-errors'
import { cancelPendingNudges, requestNudgePermission } from '@/services/nudges'
import { ensureNotificationPermission } from '@/services/notifications'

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
    Alert.alert('Disconnect wallet?', 'Teza8 forgets this wallet on this phone. Your funds are not touched.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Disconnect', style: 'destructive', onPress: () => resetWalletConnection(disconnect) },
    ])

  const resetWallet = () =>
    Alert.alert(
      'Reset wallet connection?',
      `Use this if your wallet keeps failing to connect. ${POWER_SAVING_HINT} Teza8 clears its saved authorization on this phone; your wallet and funds are not touched. If the approval still never appears, force stop Phantom in Settings > Apps, then connect again.`,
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

  const checkPayments = async () => {
    setChecking(true)
    const n = await checkNewPayments().catch(() => 0)
    setChecking(false)
    Alert.alert('Circle payments', n ? `${n} new payment${n === 1 ? '' : 's'} found.` : 'You are up to date.')
  }

  return (
    <Screen>
      <Reveal index={0}>
        <ScreenHeader title="Settings" />
      </Reveal>

      <Reveal index={1}>
        <ListSection>
          <ListRow
            leading={<Avatar id={profile.avatar} size={44} />}
            title={profile.name || 'Add your name'}
            subtitle={address ? shortAddress(address, 6) : 'Name, avatar, wallet and holdings'}
            onPress={() => router.push('/profile')}
          />
        </ListSection>
      </Reveal>

      <Reveal index={2}>
        <ListSection
          title="Wallet"
          footer={`Circles can be paid in ${tokensFor()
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
            subtitle="Approval not showing? Turn off Power saving mode first"
            destructive
            onPress={resetWallet}
            chevron={false}
          />
        </ListSection>
      </Reveal>
      {!address ? (
        <Reveal index={3}>
          <ConnectCard />
        </Reveal>
      ) : null}

      <Reveal index={4}>
        <ListSection title="Notifications">
          <ListRow
            icon="bell"
            title="Circle reminders"
            subtitle="Payment due, your payout turn, members paid"
            right={<Toggle value={settings.notifications} onChange={(v) => update({ notifications: v })} />}
          />
          <ListRow
            icon="activity"
            title="Smart nudges"
            subtitle="Up to 2 a day: big market moves, your Circles, prediction rounds"
            right={
              <Toggle
                value={settings.nudges}
                onChange={async (v) => {
                  await update({ nudges: v })
                  if (v) {
                    const ok = await requestNudgePermission().catch(() => false)
                    if (!ok)
                      Alert.alert(
                        'Notifications are off',
                        'Allow notifications for Teza8 in your phone settings to get smart nudges.',
                      )
                  } else cancelPendingNudges().catch(() => {})
                }}
              />
            }
          />
          <ListRow
            icon="wallet"
            title="Money received"
            subtitle="Tells you when SOL or a token lands in your wallet, from anyone"
            right={
              <Toggle
                value={settings.moneyAlerts}
                onChange={async (v) => {
                  await update({ moneyAlerts: v })
                  if (v) {
                    const ok = await ensureNotificationPermission().catch(() => false)
                    if (!ok)
                      Alert.alert(
                        'Notifications are off',
                        'Allow notifications for Teza8 in your phone settings to hear when money lands.',
                      )
                  }
                }}
              />
            }
          />
          <ListRow icon="check" title="Check payments now" loading={checking} onPress={checkPayments} />
        </ListSection>
      </Reveal>

      <Reveal index={5}>
        <ListSection title="Ask Teza8">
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
      </Reveal>

      <Reveal index={6}>
        <ListSection
          title="Home screen"
          footer="Resize the widget from 2x1 to 4x3. Small rotates SKR, SOL, BTC and ETH, medium lists SKR, SOL and BTC, large adds ETH, JUP and the tiles below."
        >
          <ListRow
            icon="grid"
            title="Add widget"
            onPress={() =>
              requestPinWidget().catch(() =>
                Alert.alert('Add it from your launcher', 'Long-press the home screen, then Widgets, then Teza8.'),
              )
            }
          />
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
      </Reveal>

      <Reveal index={7}>
        <ListSection title="Advanced">
          <ListRow
            icon="server"
            title="Price data source"
            subtitle="CoinGecko through the Teza8 proxy. No key on this phone."
            value={customProxy ? 'Custom' : 'Default'}
            onPress={() => setShowAdvanced((s) => !s)}
          />
        </ListSection>
      </Reveal>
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

      <Reveal index={8}>
        <ListSection
          title="About"
          footer="Teza8 stores only public data on this phone: settings, your name and avatar, Circles and the names you give wallets. Keys stay in your wallet."
        >
          <ListRow icon="shield" title="Privacy" subtitle="No account, no tracking, keys never leave your wallet" />
          <ListRow icon="code" title="Source code" value="GitHub" onPress={() => Linking.openURL(REPO_URL)} />
          <ListRow icon="external" title="Price data by CoinGecko" onPress={() => Linking.openURL(COINGECKO_URL)} />
          <ListRow icon="info" title="Version" value={version} />
        </ListSection>
      </Reveal>

      <Reveal index={9}>
        <View
          accessible
          accessibilityLabel={`${APP_NAME}. ${APP_TAGLINE}`}
          style={{ alignItems: 'center', gap: 6, marginTop: space.sm }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <FocusedTeza8Logo size={24} />
            <Teza8Wordmark size={18} />
          </View>
          <Muted style={{ textAlign: 'center' }}>{APP_TAGLINE}</Muted>
        </View>
      </Reveal>
      <Reveal index={9}>
        <Attribution onchain />
      </Reveal>
    </Screen>
  )
}
