import { CameraView, useCameraPermissions } from 'expo-camera'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Button, ErrorText, Field, H2, Muted, Screen } from '@/components/ui'
import { deliverScan } from '@/services/scan-bus'
import { encodeInvite, parseInviteUrl } from '@/lib/circle/invite'

/** QR scanner for Circle invites (default) or wallet addresses (mode=address). */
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
    try {
      const circle = parseInviteUrl(data)
      handled.current = true
      router.replace({ pathname: '/join', params: { v: '1', d: encodeInvite(circle) } })
    } catch (e) {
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
        label={mode === 'address' ? 'Or paste an address' : 'Or paste an invite link'}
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
