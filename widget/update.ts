import React from 'react'
import { requestWidgetUpdate } from 'react-native-android-widget'
import { OrbitWidget } from './OrbitWidget'
import { loadPortfolio } from '@/services/portfolio'
import { checkGenesis, fetchCirclePayments } from '@/services/solana'
import {
  loadCircles,
  loadSettings,
  loadSnapshot,
  loadWalletAddress,
  saveSnapshot,
  WidgetSnapshot,
} from '@/services/storage'
import { CoinGeckoClient } from '@/services/coingecko'
import { currentRound, nextCircleEvent, potUsd } from '@/lib/circle/rounds'
import { potSummary } from '@/lib/circle/ledger'
import { Circle } from '@/lib/circle/types'
import { changeLabel, formatUsd, SimplePrice, usd24hChange, usdPrice } from '@/lib/pricing'
import { SKR_COINGECKO_ID } from '@/lib/config'
import { coingeckoIdsFor } from '@/lib/tokens'

export const WIDGET_NAME = 'OrbitWidget'

/** The Circle the widget's pot line is about: the one with the member's next event, else the first active one. */
function pickCircle(circles: Circle[], me: string): Circle | null {
  const ev = nextCircleEvent(circles, me)
  const mine = circles.filter((c) => c.members.includes(me))
  return (
    (ev && mine.find((c) => c.id === ev.circleId)) ||
    mine.find((c) => currentRound(c).stage === 'active') ||
    mine[0] ||
    null
  )
}

/** "Family pot $40.00/$60.00 · now $40.62": the current round's pot in USD, contributed vs live value. */
export async function potLine(circle: Circle, prices: SimplePrice): Promise<string> {
  const round = currentRound(circle).round
  const payments = (await fetchCirclePayments(circle)).filter((p) => p.round === round)
  const s = potSummary(payments, potUsd(circle), prices)
  const now = s.currentUsd !== null && s.contributedUsd > 0 ? ` · now ${formatUsd(s.currentUsd)}` : ''
  return `${circle.name} pot ${formatUsd(s.contributedUsd)}/${formatUsd(s.targetUsd)}${now}`
}

/** Gathers fresh values into a snapshot. Every step is best-effort; old values are kept on failure. */
export async function buildSnapshot(): Promise<WidgetSnapshot> {
  const [settings, address, circles, prev] = await Promise.all([
    loadSettings(),
    loadWalletAddress(),
    loadCircles(),
    loadSnapshot(),
  ])
  const snap: WidgetSnapshot = prev ?? {
    updatedAt: 0,
    walletValue: null,
    skrPrice: null,
    skrChange: null,
    nextEvent: null,
    potValue: null,
    genesis: false,
  }
  const cg = new CoinGeckoClient(settings.proxyUrl)
  let prices: SimplePrice = {}
  try {
    prices = await cg.simplePrice([SKR_COINGECKO_ID, ...coingeckoIdsFor('mainnet')])
    const p = usdPrice(prices, SKR_COINGECKO_ID)
    if (p !== null) snap.skrPrice = formatUsd(p)
    snap.skrChange = usd24hChange(prices, SKR_COINGECKO_ID)
  } catch {}
  if (address) {
    try {
      const pf = await loadPortfolio(address, settings.network, settings.proxyUrl)
      snap.walletValue = formatUsd(pf.totalUsd)
      snap.walletChange = pf.totalUsd > 0 ? changeLabel(pf.change24hUsd, pf.change24hPct) : null
      snap.walletUp = pf.change24hUsd >= 0
    } catch {}
    const ev = nextCircleEvent(circles, address)
    snap.nextEvent = ev
      ? ev.kind === 'collect'
        ? `You collect ${formatUsd(ev.amountUsd)} · ${ev.circleName} · ${ev.date.toISOString().slice(5, 10)}`
        : `Pay ${formatUsd(ev.amountUsd)} · ${ev.circleName} · ${ev.date.toISOString().slice(5, 10)}`
      : null
    const circle = pickCircle(circles, address)
    if (circle) snap.potValue = await potLine(circle, prices).catch(() => snap.potValue)
    else snap.potValue = null
    if (!prev || Date.now() - prev.updatedAt > 6 * 3_600_000) {
      snap.genesis = await checkGenesis(address)
        .then((m) => m.length > 0)
        .catch(() => snap.genesis)
    }
  }
  snap.updatedAt = Date.now()
  await saveSnapshot(snap)
  return snap
}

export async function refreshWidget() {
  const snap = await buildSnapshot()
  await requestWidgetUpdate({
    widgetName: WIDGET_NAME,
    renderWidget: () => React.createElement(OrbitWidget, { snapshot: snap }),
  }).catch(() => {})
  return snap
}
