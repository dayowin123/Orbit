import * as Clipboard from 'expo-clipboard'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { Body, Button, Card, Field, H1, H2, Label, Muted, Row, Screen } from '@/components/ui'
import { Avatar } from '@/components/avatar'
import { Icon } from '@/components/icon'
import { colors, space } from '@/constants/theme'
import { useCircles } from '@/services/hooks'
import { useProfile } from '@/services/profile'
import { ALL_AVATARS } from '@/lib/avatars'
import { MAX_NAME_LENGTH } from '@/lib/settings'
import { shortAddress } from '@/lib/address'

/** Profile: name, avatar (one of 30 bundled pictures), wallet address and Circles count. Stored on this phone. */
export default function ProfileScreen() {
  const router = useRouter()
  const profile = useProfile()
  const { circles } = useCircles()
  const [name, setName] = useState(profile.name)
  const joined = profile.address ? circles.filter((c) => c.members.includes(profile.address!)).length : 0
  const dirty = name.trim() !== profile.name

  return (
    <Screen>
      <View style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.md }}>
        <Avatar id={profile.avatar} size={96} />
        <H1>{profile.name || 'No name yet'}</H1>
        {profile.address ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Copy wallet address"
            onPress={async () => {
              await Clipboard.setStringAsync(profile.address!)
              Alert.alert('Copied', 'Wallet address copied')
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            <Muted>{shortAddress(profile.address, 6)}</Muted>
            <Icon name="copy" size={14} color={colors.muted} />
          </Pressable>
        ) : (
          <Muted>No wallet connected</Muted>
        )}
      </View>

      <Card>
        <Row>
          <Muted>Circles joined</Muted>
          <Body style={{ fontWeight: '600' }}>{joined}</Body>
        </Row>
        <Row>
          <Muted>Circles on this phone</Muted>
          <Body style={{ fontWeight: '600' }}>{circles.length}</Body>
        </Row>
      </Card>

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
        <Button title="Save name" disabled={!dirty} onPress={() => profile.setName(name)} />
      </Card>

      <Card style={{ gap: space.md }}>
        <Row>
          <H2>Avatar</H2>
          {profile.chosenAvatar !== null ? (
            <Muted onPress={() => profile.setAvatar(null)}>Use wallet default</Muted>
          ) : (
            <Label>Wallet default</Label>
          )}
        </Row>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, justifyContent: 'space-between' }}>
          {ALL_AVATARS.map((id) => (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityState={{ selected: id === profile.avatar }}
              accessibilityLabel={`Choose avatar ${id + 1}`}
              onPress={() => profile.setAvatar(id)}
              style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
            >
              <Avatar id={id} size={52} selected={id === profile.avatar} />
            </Pressable>
          ))}
        </View>
        <Muted>Pictures are made by Orbit and stored on this phone.</Muted>
      </Card>
      <Button title="Done" variant="secondary" onPress={() => router.back()} />
    </Screen>
  )
}
