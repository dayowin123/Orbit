import { useState } from 'react'
import { Alert } from 'react-native'
import { Button, Chip, Field, H2, Muted, Row } from './ui'
import { AlertCondition, describeAlert, newAlertId, PriceAlert, validateAlertInput } from '@/lib/alerts'
import { useAlerts } from '@/services/alerts'
import { ensureNotificationPermission } from '@/services/notifications'

/** "Set alert" for a CoinGecko coin or a Solana token. Checked about every 30 min and when Teza8 opens. */
export function AlertForm({
  kind,
  refId,
  symbol,
  name,
  priceUsd,
}: {
  kind: 'coin' | 'token'
  refId: string
  symbol: string
  name: string
  priceUsd: number | null
}) {
  const { alerts, add, remove } = useAlerts()
  const [condition, setCondition] = useState<AlertCondition>('above')
  const [value, setValue] = useState('')
  const mine = alerts.filter((a) => a.kind === kind && a.ref === refId)

  const save = async () => {
    const v = Number(value.replace(/[$,%\s]/g, ''))
    const problem = validateAlertInput(condition, v)
    if (problem) return Alert.alert('Check the number', problem)
    const ok = await ensureNotificationPermission().catch(() => false)
    const alert: PriceAlert = {
      id: newAlertId(),
      kind,
      ref: refId,
      symbol,
      name,
      condition,
      value: v,
      createdAt: Date.now(),
      active: true,
    }
    await add(alert)
    setValue('')
    Alert.alert(
      'Alert set',
      `${describeAlert(alert)}. Teza8 checks CoinGecko about every 30 minutes and when you open the app.${ok ? '' : ' Turn on notifications for Teza8 to get it.'}`,
    )
  }

  return (
    <>
      <H2>Set a price alert</H2>
      <Row style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
        <Chip label="Goes above" active={condition === 'above'} onPress={() => setCondition('above')} />
        <Chip label="Drops below" active={condition === 'below'} onPress={() => setCondition('below')} />
        <Chip label="Moves % in 24h" active={condition === 'move'} onPress={() => setCondition('move')} />
      </Row>
      <Field
        label={condition === 'move' ? 'Percent move (up or down)' : 'Price in US dollars'}
        value={value}
        onChangeText={setValue}
        keyboardType="decimal-pad"
        placeholder={condition === 'move' ? '10' : priceUsd !== null ? String(Number(priceUsd.toPrecision(4))) : '1.00'}
      />
      <Button title="Save alert" onPress={save} />
      {mine.map((a) => (
        <Row key={a.id}>
          <Muted>
            {describeAlert(a)}
            {a.active ? '' : ' · done'}
          </Muted>
          <Muted onPress={() => remove(a.id)}>Remove</Muted>
        </Row>
      ))}
    </>
  )
}
