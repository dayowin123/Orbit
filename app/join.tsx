import { useLocalSearchParams, useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { Body, Button, Card, ErrorText, H1, H2, Muted, Row, Screen } from '@/components/ui'
import { useCircles, useLabels, useWalletAddress } from '@/services/hooks'
import { useSettings } from '@/components/settings-provider'
import { upsertCircle } from '@/services/storage'
import { decodeInvite } from '@/lib/circle/invite'
import { potUsd, roundDueDate } from '@/lib/circle/rounds'
import { formatUsd } from '@/lib/pricing'
import { tokensFor } from '@/lib/tokens'
import { shortAddress } from '@/lib/address'

/** Handles orbit://join?v=1&d=<base64url> deep links and scanned invites. */
export default function JoinScreen() {
  const { d, v } = useLocalSearchParams<{ d?: string; v?: string }>()
  const router = useRouter()
  const me = useWalletAddress()
  const { refresh } = useCircles()
  const { labels } = useLabels()
  const { settings, update } = useSettings()
  const [saving, setSaving] = useState(false)
  const parsed = useMemo(() => {
    try {
      if (v && v !== '1' && v !== '2') throw new Error(`Unsupported invite version ${v}`)
      if (!d) throw new Error('No invite data in this link')
      return { circle: decodeInvite(d), error: null }
    } catch (e) {
      return { circle: null, error: e }
    }
  }, [d, v])

  if (!parsed.circle) {
    return (
      <Screen>
        <H1>Invite problem</H1>
        <ErrorText error={parsed.error} />
      </Screen>
    )
  }
  const c = parsed.circle
  const isMember = !!me && c.members.includes(me)

  return (
    <Screen>
      <H1>{c.name}</H1>
      <Card>
        <Body>
          {formatUsd(c.amountUsd)} share {c.cadence} · {c.members.length} members · pot {formatUsd(potUsd(c))}
        </Body>
        <Muted>
          Pay in{' '}
          {tokensFor(c.network)
            .map((t) => t.symbol)
            .join(', ')}{' '}
          at the live CoinGecko price.
        </Muted>
        <Muted>
          Starts {roundDueDate(c, 1).toDateString()} on {c.network}
        </Muted>
      </Card>
      <Card>
        <H2>Payout order</H2>
        {c.members.map((m, i) => (
          <Row key={m}>
            <Body>
              {i + 1}. {m === me ? 'You' : (labels[m] ?? shortAddress(m))}
            </Body>
            <Muted>
              {roundDueDate(c, i + 1)
                .toDateString()
                .slice(4)}
            </Muted>
          </Row>
        ))}
      </Card>
      {!me ? <Muted>Connect your wallet first so Orbit can show your turn.</Muted> : null}
      {me && !isMember ? (
        <Muted>Your connected wallet is not in this Circle. You can still follow it, but you cannot contribute.</Muted>
      ) : null}
      {settings.network !== c.network ? (
        <Muted>This Circle is on {c.network}. Orbit will switch networks.</Muted>
      ) : null}
      <Button
        title={isMember ? 'Add Circle' : 'Follow Circle'}
        loading={saving}
        onPress={async () => {
          setSaving(true)
          await upsertCircle(c)
          if (settings.network !== c.network) await update({ network: c.network })
          refresh()
          router.replace(`/circle/${c.id}`)
        }}
      />
    </Screen>
  )
}
