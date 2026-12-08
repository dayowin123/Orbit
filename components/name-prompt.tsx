import { useState } from 'react'
import { KeyboardAvoidingView, Modal, Platform, View } from 'react-native'
import { colors, radius, space } from '@/constants/theme'
import { MAX_NAME_LENGTH } from '@/lib/settings'
import { useKeyboardInset } from '@/services/keyboard'
import { Button, Field, H1, Muted, Row } from './ui'
import { Avatar } from './avatar'
import { randomAvatar } from '@/lib/avatars'

/** One-time "What should we call you?" sheet on first launch. Skippable; the name can be changed in Settings. */
export function NamePrompt({
  visible,
  onSave,
  onSkip,
}: {
  visible: boolean
  onSave: (n: string, avatar: number) => void
  onSkip: (avatar: number) => void
}) {
  const [name, setName] = useState('')
  // A random picture from the start; Shuffle picks another. It can be changed later in Profile.
  const [avatar, setAvatar] = useState(() => randomAvatar())
  // Android draws edge-to-edge, so the sheet is lifted by the keyboard height by hand.
  const keyboard = useKeyboardInset()
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => onSkip(avatar)}
      statusBarTranslucent
    >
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
            paddingBottom: space.xxl + (Platform.OS === 'android' ? keyboard : 0),
            gap: space.md,
          }}
        >
          <Row style={{ justifyContent: 'flex-start', gap: space.md }}>
            <Avatar id={avatar} size={64} />
            <Button
              title="Shuffle"
              icon="refresh"
              variant="secondary"
              onPress={() => setAvatar(randomAvatar(avatar))}
            />
          </Row>
          <H1>What should we call you?</H1>
          <Muted>Orbit uses it to greet you, and your Circle members see it next to your picture.</Muted>
          <Field
            value={name}
            onChangeText={setName}
            placeholder="Your name or handle"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={MAX_NAME_LENGTH + 1}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={() => name.trim() && onSave(name, avatar)}
          />
          <Button title="Save" onPress={() => onSave(name, avatar)} disabled={!name.trim()} />
          <Button title="Skip" variant="ghost" onPress={() => onSkip(avatar)} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
