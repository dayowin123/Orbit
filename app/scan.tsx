import { CameraView, useCameraPermissions } from 'expo-camera'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Button, ErrorText, Field, H2, Muted, Screen } from '@/components/ui'
import { deliverScan } from '@/services/scan-bus'
import { encodeInvite, parseInviteUrl } from '@/lib/circle/invite'
import { extractMint } from '@/lib/onchain'

/**
 * QR scanner for Circle invites (default), wallet addresses (mode=address), or Solana tokens
 * (mode=token, "Scan before you buy"). In the default mode a token address that is not an
 * invite also opens the token check.
 */
export default function ScanScreen() {
  const { mode } = useLocalSearchParams<{ mode?: string }>()
  const router = useRouter()
  const [permission, requestPermission] = useCameraPermissions()
  const [manual, setManual] = useState('')
  const [error, setError] = useState<unknown>(null)
  const handled = useRef(false)

  const handle = (data: string) => {
    if (handled.current) return
    if (mode === 'address') {
      handled.current = true
      deliverScan(data)
      router.back()
      return
    }
    const mint = extractMint(data)
    if (mode === 'token') {
      if (!mint) return setError(new Error('That QR code does not contain a Solana token address.'))
      handled.current = true
      router.replace(`/token/${mint}`)
      return
    }
    try {
      const circle = parseInviteUrl(data)
      handled.current = true
      router.replace({ pathname: '/join', params: { v: '1', d: encodeInvite(circle) } })
    } catch (e) {
      if (mint) {
        handled.current = true
        router.replace(`/token/${mint}`)
        return
      }
      setError(e)
    }
  }

  return (
    <Screen scroll={false}>
      {!permission?.granted ? (
        <>
          <H2>Camera access</H2>
          <Muted>Orbit needs the camera only to read QR codes.</Muted>
          <Button title="Allow camera" onPress={requestPermission} />
        </>
      ) : (
        <View style={styles.frame}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={(r) => handle(r.data)}
          />
        </View>
      )}
      <ErrorText error={error} />
      <Field
        label={
          mode === 'address'
            ? 'Or paste an address'
            : mode === 'token'
              ? 'Or paste a token address'
              : 'Or paste an invite link or token address'
        }
        value={manual}
        onChangeText={setManual}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Button
        title="Use pasted text"
        variant="secondary"
        onPress={() => handle(manual.trim())}
        disabled={!manual.trim()}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  frame: { height: 320, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' },
})
