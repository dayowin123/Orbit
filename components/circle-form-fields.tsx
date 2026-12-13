import { Pressable, View } from 'react-native'
import { colors, radius, space } from '@/constants/theme'
import { addDaysIso, CadenceChoice, friendlyDate, relativeDay, todayIso } from '@/lib/circle/form'
import { MAX_CUSTOM_DAYS } from '@/lib/circle/types'
import { Icon } from './icon'
import { Body, Chip, Field, Label, Muted, Row } from './ui'

/** "How often": Weekly, Every 2 weeks, or Custom with a days box (1 to 365). */
export function CadencePicker({
  choice,
  days,
  onChoice,
  onDays,
}: {
  choice: CadenceChoice
  days: string
  onChoice: (c: CadenceChoice) => void
  onDays: (d: string) => void
}) {
  return (
    <View style={{ gap: space.sm }}>
      <Label>How often</Label>
      <Row style={{ justifyContent: 'flex-start', gap: space.xs, flexWrap: 'wrap' }}>
        <Chip label="Weekly" active={choice === 'weekly'} onPress={() => onChoice('weekly')} />
        <Chip label="Every 2 weeks" active={choice === 'biweekly'} onPress={() => onChoice('biweekly')} />
        <Chip label="Custom" active={choice === 'custom'} onPress={() => onChoice('custom')} />
      </Row>
      {choice === 'custom' ? (
        <Field
          value={days}
          onChangeText={(t) => onDays(t.replace(/[^\d]/g, '').slice(0, 3))}
          keyboardType="number-pad"
          placeholder="3"
          maxLength={3}
          accessibilityLabel="Days between contributions"
          left={<Muted style={{ marginLeft: space.md }}>Every</Muted>}
          right={<Muted style={{ marginRight: space.md }}>days</Muted>}
        />
      ) : null}
      {choice === 'custom' ? <Muted>From 1 to {MAX_CUSTOM_DAYS} days.</Muted> : null}
    </View>
  )
}

/** A date picked with back / forward arrows (one day each), no keyboard and no native picker. */
export function DateStepper({
  label,
  value,
  onChange,
  min = todayIso(),
}: {
  label: string
  value: string
  onChange: (iso: string) => void
  min?: string
}) {
  const rel = relativeDay(value, todayIso())
  const canBack = value > min
  const step = (n: number) => {
    const next = addDaysIso(value, n)
    onChange(next < min ? min : next)
  }
  return (
    <View style={{ gap: 6 }}>
      <Label>{label}</Label>
      <Row
        style={{
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: radius.md,
          paddingHorizontal: space.xs,
          paddingVertical: space.xs,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Day before"
          disabled={!canBack}
          onPress={() => step(-1)}
          style={{ padding: space.md, opacity: canBack ? 1 : 0.35 }}
        >
          <Icon name="chevronLeft" size={18} color={colors.text} />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Body style={{ fontWeight: '600' }}>{friendlyDate(value)}</Body>
          {rel ? <Muted>{rel}</Muted> : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Day after"
          onPress={() => step(1)}
          style={{ padding: space.md }}
        >
          <Icon name="chevronRight" size={18} color={colors.text} />
        </Pressable>
      </Row>
    </View>
  )
}
