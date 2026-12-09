import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { Body, Button, Card, Chip, ErrorText, Field, H2, Muted, Pill, Row, Screen } from '@/components/ui'
import { ConnectCard } from '@/components/connect-card'
import { colors } from '@/constants/theme'
import { Avatar } from '@/components/avatar'
import { Icon } from '@/components/icon'
import { useProfile } from '@/services/profile'
import { useCircles, useLabels, useWalletAddress } from '@/services/hooks'
import { setLabel, upsertCircle } from '@/services/storage'
import { publishCircle } from '@/services/circle-sync'
import { avatarForAddress } from '@/lib/avatars'
import { pickContactName } from '@/services/contacts'
import { expectScan } from '@/services/scan-bus'
import { generateCircleId, validateCircle } from '@/lib/circle/invite'
import { Cadence, Circle } from '@/lib/circle/types'
import { isValidAddress, shortAddress } from '@/lib/address'
import { tokensFor } from '@/lib/tokens'
import { useSettings } from '@/components/settings-provider'

function tomorrowIso() {
  const d = new Date(Date.now() + 86_400_000)
  return d.toISOString().slice(0, 10)
}

interface Member {
  address: string
  name: string
}

export default function NewCircleScreen() {
  const router = useRouter()
  const me = useWalletAddress()
  const profile = useProfile()
  const { refresh } = useCircles()
  const { labels, refresh: refreshLabels } = useLabels()
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('20')
  const [cadence, setCadence] = useState<Cadence>('weekly')
  const [startDate, setStartDate] = useState(tomorrowIso())
  const [list, setList] = useState<Member[]>([])
  const [newAddr, setNewAddr] = useState('')
  const [newName, setNewName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { settings } = useSettings()
  const network = settings.network

  if (!me)
    return (
      <Screen>
        <ConnectCard message="Connect the wallet that will take part in this Circle." />
      </Screen>
    )

  // The connected wallet is always a member; it starts first and can be reordered.
  const finalList: Member[] = list.some((m) => m.address === me) ? list : [{ address: me, name: 'You' }, ...list]

  const addMember = (address: string, label: string) => {
    const a = address.trim()
    if (!isValidAddress(a)) return setError('That is not a valid Solana address')
    if (finalList.some((m) => m.address === a)) return setError('That member is already in the Circle')
    setList([...finalList, { address: a, name: label.trim() || labels[a] || '' }])
    setNewAddr('')
    setNewName('')
    setError(null)
  }

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= finalList.length) return
    const next = [...finalList]
    ;[next[i], next[j]] = [next[j], next[i]]
    setList(next)
  }

  const create = async () => {
    const circle: Circle = {
      // Test Circles carry the network in their id too, so it survives the shared Circle server.
      id: generateCircleId(Math.random, network),
      name: name.trim(),
      amountUsd: Number(amount.replace(/^\$/, '').replace(/,/g, '')),
      cadence,
      startDate,
      members: finalList.map((m) => m.address),
      network,
    }
    const errors = validateCircle(circle)
    if (errors.length) return setError(errors.join('\n'))
    for (const m of finalList) if (m.name && m.name !== 'You') await setLabel(m.address, m.name)
    await upsertCircle(circle)
    // Share it so added wallets see it (and get notified) and people who scan the QR show up here.
    const names: Record<string, string> = {}
    for (const m of finalList) if (m.name && m.name !== 'You') names[m.address] = m.name
    await publishCircle(circle, { host: me, profile: { name: profile.name, avatar: profile.avatar }, names }).catch(
      () => null, // offline: the background sync shares it later
    )
    refresh()
    refreshLabels()
    router.replace(`/circle/${circle.id}?share=1`)
  }

  return (
    <Screen>
      {network === 'devnet' ? (
        <Card style={{ borderColor: colors.amber }}>
          <Row style={{ justifyContent: 'flex-start', gap: 8 }}>
            <Pill label="Test network" tint={colors.amber} />
          </Row>
          <Muted>
            This Circle runs on Solana devnet with free test SOL and USDC. Nothing in it has real value, and it only
            shows while Orbit is on Test.
          </Muted>
        </Card>
      ) : null}
      <Field label="Circle name" value={name} onChangeText={setName} placeholder="Family savings" maxLength={40} />
      <Field
        label="Share per member per round (US dollars)"
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        placeholder="20"
      />
      <Muted>
        e.g. $20 a week. Each member pays their share in{' '}
        {tokensFor(network)
          .map((t) => t.symbol)
          .join(', ')}{' '}
        on Solana at the live CoinGecko price when they pay.
      </Muted>
      <View style={{ gap: 6 }}>
        <Muted>How often</Muted>
        <Row style={{ justifyContent: 'flex-start' }}>
          <Chip label="Weekly" active={cadence === 'weekly'} onPress={() => setCadence('weekly')} />
          <Chip label="Every 2 weeks" active={cadence === 'biweekly'} onPress={() => setCadence('biweekly')} />
        </Row>
      </View>
      <Field
        label="First round (YYYY-MM-DD, UTC)"
        value={startDate}
        onChangeText={setStartDate}
        autoCapitalize="none"
      />

      <Card>
        <H2>Members and payout order</H2>
        <Muted>
          Member 1 collects in round 1, member 2 in round 2, and so on. Use the arrows to reorder. You can also start
          alone and let people join by scanning the QR.
        </Muted>
        {finalList.map((m, i) => (
          <Row key={m.address} style={{ paddingVertical: 4 }}>
            <Avatar id={m.address === me ? profile.avatar : avatarForAddress(m.address)} size={28} />
            <View style={{ flex: 1 }}>
              <Body>
                {i + 1}. {m.name || labels[m.address] || shortAddress(m.address)}
              </Body>
              <Muted>{shortAddress(m.address, 6)}</Muted>
            </View>
            <Pressable accessibilityLabel="Move up" onPress={() => move(i, -1)} style={{ padding: 8 }}>
              <Icon name="chevronUp" size={18} color={colors.muted} />
            </Pressable>
            <Pressable accessibilityLabel="Move down" onPress={() => move(i, 1)} style={{ padding: 8 }}>
              <Icon name="chevronDown" size={18} color={colors.muted} />
            </Pressable>
            {m.address !== me ? (
              <Pressable
                accessibilityLabel="Remove member"
                onPress={() => setList(finalList.filter((x) => x.address !== m.address))}
                style={{ padding: 8 }}
              >
                <Icon name="close" size={18} color={colors.red} />
              </Pressable>
            ) : null}
          </Row>
        ))}
        <Field
          label="Add member wallet address"
          value={newAddr}
          onChangeText={setNewAddr}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Solana address"
        />
        <Field label="Name (optional)" value={newName} onChangeText={setNewName} placeholder="e.g. Sam" />
        <Row style={{ gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button title="Add" variant="secondary" onPress={() => addMember(newAddr, newName)} />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              title="Scan"
              variant="secondary"
              onPress={() => {
                expectScan((data) => setNewAddr(data.replace(/^solana:/, '').split('?')[0]))
                router.push('/scan?mode=address')
              }}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              title="Contact"
              variant="secondary"
              onPress={async () => {
                try {
                  const c = await pickContactName()
                  if (c) {
                    setNewName(c.name)
                    if (c.address) setNewAddr(c.address)
                  }
                } catch (e) {
                  Alert.alert('Contacts', e instanceof Error ? e.message : String(e))
                }
              }}
            />
          </View>
        </Row>
      </Card>

      {error ? <ErrorText error={error} /> : null}
      <Button title="Create Circle" onPress={create} disabled={!name.trim()} />
    </Screen>
  )
}
