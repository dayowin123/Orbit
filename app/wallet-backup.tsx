import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Body, Button, Card, ErrorText, H2, Muted, Screen, Text } from '@/components/ui'
import { Icon } from '@/components/icon'
import { colors, fonts, space } from '@/constants/theme'
import { backupWords } from '@/lib/hd-wallet'
import { AuthCancelled, markBackedUp, revealBackupWords, useTeza8Wallet } from '@/services/teza8-wallet'

/**
 * Backup for the Teza8 Wallet: the 12 recovery words after the fingerprint, then "I wrote them
 * down". It can be skipped and done later from Profile (Home keeps a reminder until then). The
 * words are only shown on this screen; they are never copied, sent or stored outside the keystore.
 */
export default function WalletBackupScreen() {
  const { first } = useLocalSearchParams<{ first?: string }>()
  const router = useRouter()
  const wallet = useTeza8Wallet()
  const [words, setWords] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'))

  const reveal = async () => {
    setBusy(true)
    setError(null)
    try {
      setWords(await revealBackupWords())
    } catch (e) {
      if (!(e instanceof AuthCancelled)) setError(e)
    } finally {
      setBusy(false)
    }
  }
  const done = async () => {
    await markBackedUp()
    wallet.refresh()
    setWords(null)
    close()
  }

  return (
    <Screen>
      <Card style={{ gap: space.sm }}>
        <Icon name="shield" size={24} color={colors.accent} />
        <H2>{first ? 'Your Teza8 Wallet is ready' : 'Back up your Teza8 Wallet'}</H2>
        <Body>
          It lives on this phone, next to Phantom. Send from it with your fingerprint, no app switch. Phantom stays your
          main wallet for Circles and predictions.
        </Body>
        <Muted>
          Write the 12 words on paper and keep them safe. They are the only way to get this wallet back if you lose the
          phone. Anyone with them can take the funds, so never share them or type them into a website.
        </Muted>
      </Card>

      {words ? (
        <Card>
          <View style={st.grid} accessibilityLabel="Your 12 backup words">
            {backupWords(words).map((w) => (
              <View key={w.n} style={st.word}>
                <Text style={st.n}>{w.n}</Text>
                <Text style={st.w}>{w.word}</Text>
              </View>
            ))}
          </View>
          <Muted>Teza8 never shows these again unless you ask with your fingerprint.</Muted>
        </Card>
      ) : null}

      <ErrorText error={error} />
      {words ? (
        <Button title="I wrote them down" icon="check" onPress={done} />
      ) : (
        <Button title="Show my 12 words" icon="shield" loading={busy} onPress={reveal} />
      )}
      {!wallet.backedUp ? (
        <Button title="Later" variant="secondary" onPress={close} />
      ) : (
        <Button title="Close" variant="secondary" onPress={close} />
      )}
      {!words ? <Muted style={{ textAlign: 'center' }}>You can do this later from Profile.</Muted> : null}
    </Screen>
  )
}

const st = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  word: {
    width: '31%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: colors.cardAlt,
  },
  n: { fontSize: 11, color: colors.muted, fontVariant: ['tabular-nums'], width: 16 },
  w: { fontSize: 14, fontFamily: fonts.semibold, color: colors.text },
})
