import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { Image, Linking, RefreshControl, View } from 'react-native'
import { Attribution, Body, Button, Card, H1, H2, Muted, Row, styles, KeyboardAwareScrollView } from '@/components/ui'
import { AlertForm } from '@/components/alert-form'
import { colors } from '@/constants/theme'
import { useTokenReport } from '@/services/discover'
import { ageText, looksLikeMint, RiskLevel, summarizeRisk } from '@/lib/onchain'
import { formatUsd } from '@/lib/pricing'
import { shortAddress } from '@/lib/address'

const compact = (n: number | null | undefined) =>
  n == null ? null : `$${Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(n)}`

const LEVEL: Record<RiskLevel, { label: string; color: string }> = {
  high: { label: 'High risk', color: colors.red },
  medium: { label: 'Be careful', color: colors.amber },
  lower: { label: 'Fewer red flags', color: colors.green },
  unknown: { label: 'Not enough data', color: colors.muted },
}

function Line({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null // hide fields the plan or token does not return
  return (
    <Row>
      <Muted>{label}</Muted>
      <Body>{value}</Body>
    </Row>
  )
}

/** Scan before you buy: CoinGecko onchain data for any Solana token mint, in plain words. */
export default function TokenScreen() {
  const { address } = useLocalSearchParams<{ address: string }>()
  const router = useRouter()
  const valid = !!address && looksLikeMint(address)
  const { token, pools, info } = useTokenReport(valid ? address : undefined)
  const t = token.data ?? null
  const ps = pools.data ?? []
  const i = info.data ?? null
  const risk = summarizeRisk(t, i, ps)
  const loading = token.isLoading || pools.isLoading || info.isLoading
  const lvl = LEVEL[loading ? 'unknown' : risk.level]
  const buys = ps.reduce((s, p) => s + (p.buys24h ?? 0), 0)
  const sells = ps.reduce((s, p) => s + (p.sells24h ?? 0), 0)

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: t ? `${t.symbol} check` : 'Token check' }} />
      <KeyboardAwareScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl
            tintColor={colors.text}
            refreshing={token.isFetching}
            onRefresh={() => {
              token.refetch()
              pools.refetch()
              info.refetch()
            }}
          />
        }
      >
        {!valid ? <Muted>That is not a Solana token address.</Muted> : null}
        <Row style={{ justifyContent: 'flex-start', gap: 10 }}>
          {t?.imageUrl ? (
            <Image source={{ uri: t.imageUrl }} style={{ width: 36, height: 36, borderRadius: 18 }} />
          ) : null}
          <View style={{ flex: 1 }}>
            <H2>
              {t?.name ?? 'Solana token'} <Muted>{t?.symbol}</Muted>
            </H2>
            <Muted>{address ? shortAddress(address) : ''}</Muted>
          </View>
        </Row>
        {token.error && !t ? (
          <Muted>CoinGecko has no onchain market data for this address yet. It may be a wallet, not a token.</Muted>
        ) : null}

        <Card>
          <H2>Before you buy</H2>
          <Body style={{ color: lvl.color, fontWeight: '700' }}>{loading ? 'Checking…' : lvl.label}</Body>
          {!loading
            ? risk.notes.map((n) => (
                <Muted key={n} style={{ color: colors.text }}>
                  • {n}
                </Muted>
              ))
            : null}
          <Muted>A quick checklist from CoinGecko onchain data, not financial advice.</Muted>
        </Card>

        <Card>
          <H1>{t?.priceUsd != null ? formatUsd(t.priceUsd) : loading ? '…' : '—'}</H1>
          <Line label="Market cap" value={compact(t?.marketCapUsd)} />
          <Line label="Fully diluted value" value={compact(t?.fdvUsd)} />
          <Line label="Liquidity" value={compact(t?.liquidityUsd)} />
          <Line label="24h volume" value={compact(t?.volume24hUsd)} />
          <Line label="24h trades (top pools)" value={ps.length ? `${buys} buys · ${sells} sells` : null} />
          <Line label="Holders" value={i?.holders != null ? i.holders.toLocaleString('en-US') : null} />
          <Line label="Top 10 holders own" value={i?.top10Pct != null ? `${i.top10Pct.toFixed(1)}%` : null} />
          <Line label="GT Score" value={i?.gtScore != null ? `${Math.round(i.gtScore)}/100` : null} />
          <Line label="Mint authority" value={i?.mintAuthority} />
          <Line label="Freeze authority" value={i?.freezeAuthority} />
          {t?.coingeckoId ? (
            <Button
              title="Open CoinGecko coin page"
              variant="secondary"
              onPress={() => router.push(`/coin/${t.coingeckoId}`)}
            />
          ) : null}
        </Card>

        {ps.length ? (
          <Card>
            <H2>Top pools</H2>
            {ps.slice(0, 5).map((p) => (
              <View key={p.address} style={{ paddingVertical: 6, gap: 2 }}>
                <Row>
                  <Body>{p.name}</Body>
                  <Muted>{p.dex ?? ''}</Muted>
                </Row>
                <Muted>
                  {[
                    compact(p.liquidityUsd) && `Liquidity ${compact(p.liquidityUsd)}`,
                    compact(p.volume24hUsd) && `24h vol ${compact(p.volume24hUsd)}`,
                    ageText(p.createdAt) && `${ageText(p.createdAt)} old`,
                    p.buys24h != null && p.sells24h != null && `${p.buys24h}/${p.sells24h} buys/sells`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Muted>
              </View>
            ))}
          </Card>
        ) : null}

        {i?.description || i?.websites.length ? (
          <Card>
            <H2>About</H2>
            {i?.description ? <Muted>{i.description.slice(0, 400)}</Muted> : null}
            {i?.websites.map((w) => (
              <Muted key={w} onPress={() => Linking.openURL(w)}>
                {w}
              </Muted>
            ))}
            <Muted>Token metadata is unvetted unless the token is verified.</Muted>
          </Card>
        ) : null}

        {valid && t ? (
          <Card>
            <AlertForm kind="token" refId={address} symbol={t.symbol} name={t.name} priceUsd={t.priceUsd} />
          </Card>
        ) : null}
        <Attribution onchain />
      </KeyboardAwareScrollView>
    </View>
  )
}
