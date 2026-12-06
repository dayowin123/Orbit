import { useState } from 'react'
import { KeyboardAvoidingView, Modal, Platform, View } from 'react-native'
import { colors, radius, space } from '@/constants/theme'
import { MAX_NAME_LENGTH } from '@/lib/settings'
import { Button, Field, H1, Muted } from './ui'

/** One-time "What should we call you?" sheet on first launch. Skippable; the name can be changed in Settings. */
export function NamePrompt({
  visible,
  onSave,
  onSkip,
}: {
  visible: boolean
  onSave: (n: string) => void
  onSkip: () => void
}) {
  const [name, setName] = useState('')
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onSkip} statusBarTranslucent>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}
      >
        <View
          style={{
            backgroundColor: colors.card,
            borderTopLeftRadius: radius.lg + 4,
            borderTopRightRadius: radius.lg + 4,
            padding: space.xl,
            paddingBottom: space.xxl,
            gap: space.md,
          }}
        >
          <H1>What should we call you?</H1>
          <Muted>Orbit uses it to greet you. It stays on this phone.</Muted>
          <Field
            value={name}
            onChangeText={setName}
            placeholder="Your name or handle"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={MAX_NAME_LENGTH + 1}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={() => name.trim() && onSave(name)}
          />
          <Button title="Save" onPress={() => onSave(name)} disabled={!name.trim()} />
          <Button title="Skip" variant="ghost" onPress={onSkip} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
