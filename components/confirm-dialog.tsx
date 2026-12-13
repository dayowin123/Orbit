import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from 'react-native'
import { colors, fonts, radius, space } from '@/constants/theme'
import { Text } from './ui'

/**
 * In-app confirm dialog drawn with the app's own font (Inter) and dark card. Used instead of the
 * system Alert, which on some Samsung phones falls back to a handwritten system font.
 */
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive,
  busy,
  onConfirm,
  onCancel,
}: {
  visible: boolean
  title: string
  message?: string
  confirmLabel: string
  cancelLabel?: string
  destructive?: boolean
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const tint = destructive ? colors.red : colors.accent
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <Pressable style={s.scrim} onPress={busy ? undefined : onCancel} accessibilityLabel="Close">
        <Pressable style={s.card} onPress={() => undefined} accessibilityRole="alert">
          <Text style={s.title}>{title}</Text>
          {message ? <Text style={s.message}>{message}</Text> : null}
          <View style={s.row}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={cancelLabel}
              disabled={busy}
              onPress={onCancel}
              style={({ pressed }) => [s.btn, s.cancel, pressed && { opacity: 0.8 }]}
            >
              <Text style={[s.btnText, { color: colors.text }]}>{cancelLabel}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={confirmLabel}
              disabled={busy}
              onPress={onConfirm}
              style={({ pressed }) => [s.btn, { backgroundColor: tint }, pressed && { opacity: 0.85 }]}
            >
              {busy ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <Text style={[s.btnText, { color: colors.onAccent }]}>{confirmLabel}</Text>
              )}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const s = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.xl,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.card,
    borderRadius: radius.lg + 4,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.xl,
    gap: space.md,
  },
  title: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 24, color: colors.text },
  message: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.muted },
  row: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
  btn: {
    flex: 1,
    minHeight: 46,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.md,
  },
  cancel: { backgroundColor: colors.cardAlt, borderWidth: 1, borderColor: colors.border },
  btnText: { fontFamily: fonts.semibold, fontSize: 15 },
})
