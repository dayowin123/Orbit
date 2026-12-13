import { useLocalSearchParams, useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { Alert, View } from 'react-native'
import { Body, Button, Card, ErrorText, Field, H2, ListRow, ListSection, Muted, Screen } from '@/components/ui'
import { Avatar } from '@/components/avatar'
import { space } from '@/constants/theme'
import { publishCircle } from '@/services/circle-sync'
import { useCircleMeta, useCirclePayments, useCircles, useLabels, useWalletAddress } from '@/services/hooks'
import { useProfile } from '@/services/profile'
import { upsertCircle } from '@/services/storage'
import { avatarForAddress } from '@/lib/avatars'
import { shortAddress } from '@/lib/address'
import { applyHostEdit, editDateDefault, firstEditableRound, removableMembers, removeMember } from '@/lib/circle/edit'
import { amountForRound, segmentFor } from '@/lib/circle/rounds'
import { Circle } from '@/lib/circle/types'
import { CadencePicker, DateStepper } from '@/components/circle-form-fields'
import { CadenceChoice, cadenceFromForm, choiceOf } from '@/lib/circle/form'
import { friendlyError } from '@/lib/net-errors'

/**
 * Host-only edit: name, share and schedule for rounds that have not started, and removing a
 * member who has not paid. Members see the Circle read-only. Saved through Circle sync, which
 * only accepts changes from the host's phone; every member gets an "updated by the host" alert.
 */
export default function EditCircleScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { circles, refresh } = useCircles()
  const circle = circles.find((c) => c.id === id)
  const me = useWalletAddress()
  const { meta, refresh: refreshMeta } = useCircleMeta()
  const host = circle ? (meta[circle.id]?.host ?? circle.members[0]) : null
  if (!circle || !me)
    return (
      <Screen>
        <Muted>Circle not found on this phone.</Muted>
      </Screen>
    )
  if (host !== me)
    return (
      <Screen>
        <Card>
          <H2>Only the host can edit</H2>
          <Muted>Ask the host to change the name, share or schedule. You get an alert when they do.</Muted>
        </Card>
      </Screen>
    )
  return (
    <EditForm
      circle={circle}
      me={me}
      onSaved={() => {
        refresh()
        refreshMeta()
      }}
    />
  )
}

function EditForm({ circle, me, onSaved }: { circle: Circle; me: string; onSaved: () => void }) {
  const router = useRouter()
  const profile = useProfile()
  const payments = useCirclePayments(circle)
  const { labels } = useLabels()
  const { meta } = useCircleMeta()
  const from = firstEditableRound(circle)
  const seg = from ? segmentFor(circle, from) : null
  const [name, setName] = useState(circle.name)
  const [amount, setAmount] = useState(String(from ? amountForRound(circle, from) : circle.amountUsd))
  const initial = choiceOf(seg?.cadence ?? circle.cadence)
  const [choice, setChoice] = useState<CadenceChoice>(initial.choice)
  const [customDays, setCustomDays] = useState(initial.days)
  const [date, setDate] = useState(editDateDefault(circle) ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const removable = useMemo(
    () => (payments.data ? removableMembers(circle, payments.data, me) : []),
    [circle, payments.data, me],
  )
  const nameOf = (a: string) => labels[a] || meta[circle.id]?.profiles[a]?.name || shortAddress(a)

  const publish = async (next: Circle) => {
    await publishCircle(next, { host: me, profile: { name: profile.name, avatar: profile.avatar } })
    await upsertCircle(next)
    onSaved()
  }

  const save = async () => {
    setError(null)
    setBusy(true)
    try {
      const cad = cadenceFromForm(choice, customDays)
      if ('error' in cad) throw new Error(cad.error)
      const cadence = cad.cadence
      const next = applyHostEdit(circle, {
        name,
        ...(from ? { amountUsd: Number(amount.replace(/[$,\s]/g, '')), cadence, nextDate: date } : {}),
      })
      await publish(next)
      Alert.alert('Circle updated', 'Members see the change and get an alert.')
      router.back()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  const remove = (m: string) =>
    Alert.alert(`Remove ${nameOf(m)}?`, 'They have not paid yet. Members after them move up one round.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await publish(removeMember(circle, m))
          } catch (e) {
            Alert.alert('Not removed', friendlyError(e))
          }
        },
      },
    ])

  return (
    <Screen>
      <Field label="Circle name" value={name} onChangeText={setName} maxLength={40} />
      {from ? (
        <Card style={{ gap: space.sm }}>
          <H2>{from === 1 ? 'Share and schedule' : `From round ${from}`}</H2>
          <Muted>
            {from === 1
              ? 'Nothing has started yet, so the new terms apply to every round.'
              : 'Rounds already under way keep their share and date. The change applies from the next round.'}
          </Muted>
          <Field label="Share per member (USD)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
          <CadencePicker choice={choice} days={customDays} onChoice={setChoice} onDays={setCustomDays} />
          {date ? (
            <DateStepper label={from === 1 ? 'First round' : `Round ${from}`} value={date} onChange={setDate} />
          ) : null}
        </Card>
      ) : (
        <Muted>Every round has started, so only the name can change.</Muted>
      )}
      {error ? <ErrorText error={error} /> : null}
      <Button title="Save changes" icon="check" loading={busy} onPress={save} />

      <ListSection
        title="Remove a member"
        footer="Only members who have not paid and whose payout round has not started can be removed."
      >
        {payments.isLoading ? (
          <View style={{ padding: space.lg }}>
            <Muted>Checking payments…</Muted>
          </View>
        ) : removable.length ? (
          removable.map((m) => (
            <ListRow
              key={m}
              leading={<Avatar id={meta[circle.id]?.profiles[m]?.avatar ?? avatarForAddress(m)} size={28} />}
              title={nameOf(m)}
              subtitle={shortAddress(m)}
              value="Remove"
              onPress={() => remove(m)}
              chevron={false}
            />
          ))
        ) : (
          <View style={{ padding: space.lg }}>
            <Body>No one can be removed right now.</Body>
          </View>
        )}
      </ListSection>
    </Screen>
  )
}
