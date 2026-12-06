import { useState } from 'react'
import { Alert, Linking, Switch, View } from 'react-native'
import { Attribution, Body, Button, Card, Chip, Field, H1, H2, Muted, Row, Screen } from '@/components/ui'
import { colors } from '@/constants/theme'
import { useSettings } from '@/components/settings-provider'
import { PAY_TOKENS, tokensFor } from '@/lib/tokens'
import { DEFAULT_PROXY_URL, NETWORKS, NetworkId } from '@/lib/config'
import { refreshWidget } from '@/widget/update'
import { checkNewPayments } from '@/services/background'
import { requestPinWidget } from '@/widget/pin'
import { clearChat } from '@/services/storage'
import { stopSpeaking } from '@/services/tts'

export default function SettingsScreen() {
  const { settings } = useSettings()
  return <SettingsBody key={settings.proxyUrl} />
}

function SettingsBody() {
  const { settings, update } = useSettings()
  const [proxy, setProxy] = useState(settings.proxyUrl)
  const [testing, setTesting] = useState(false)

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

  return (
    <Screen>
      <H1>Settings</H1>
      <Card>
        <H2>Network</H2>
        <Row style={{ justifyContent: 'flex-start' }}>
          {(Object.keys(NETWORKS) as NetworkId[]).map((n) => (
            <Chip
              key={n}
              label={NETWORKS[n].label}
              active={settings.network === n}
              onPress={() => update({ network: n })}
            />
          ))}
        </Row>
        <Muted>
          Pay Circles with{' '}
          {tokensFor(settings.network)
            .map((t) => t.symbol)
            .join(', ')}{' '}
          on {NETWORKS[settings.network].label}.
          {settings.network === 'devnet'
            ? ` Mainnet adds ${PAY_TOKENS.filter((t) => !t.networks.devnet)
                .map((t) => t.symbol)
                .join(', ')}.`
            : ''}
        </Muted>
        <Muted>
          All amounts are in US dollars. Devnet uses free test tokens. Seeker Genesis Token checks always use mainnet.
        </Muted>
      </Card>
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
        <Row style={{ gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button title="Save" onPress={() => update({ proxyUrl: proxy.trim() || DEFAULT_PROXY_URL })} />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Test" variant="secondary" loading={testing} onPress={testProxy} />
          </View>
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
              The assistant reads its answers aloud in a natural voice made by the Orbit proxy (Cloudflare Workers AI).
              If the voice is unavailable you still get the text.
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
          title="Clear assistant chat"
          variant="secondary"
          onPress={() =>
            clearChat()
              .then(() => Alert.alert('Chat cleared', 'The assistant forgot this conversation.'))
              .catch(() => {})
          }
        />
      </Card>
      <Card>
        <H2>Home-screen widget</H2>
        <Muted>
          Long-press your home screen → Widgets → Orbit. Shows wallet value, your Circle pot in US dollars, SKR price,
          your next Circle round and your Genesis badge.
        </Muted>
        <Button
          title="Add widget"
          variant="secondary"
          onPress={() =>
            requestPinWidget().catch(() =>
              Alert.alert('Add it from your launcher', 'Long-press the home screen, then Widgets → Orbit.'),
            )
          }
        />
        <Button
          title="Refresh widget"
          variant="secondary"
          onPress={() => refreshWidget().then(() => Alert.alert('Widget updated'))}
        />
      </Card>
      <Card>
        <H2>Privacy</H2>
        <Body>
          Orbit stores only public data on this phone: settings, Circles, wallet addresses and the names you give them.
          Keys stay in your wallet.
        </Body>
        <Muted onPress={() => Linking.openURL('https://github.com/dayowin123/Orbit')}>
          Source: github.com/dayowin123/Orbit
        </Muted>
      </Card>
      <Attribution onchain />
    </Screen>
  )
}
