import React from 'react'
import { requestWidgetUpdate } from 'react-native-android-widget'
import { OrbitWidget } from './OrbitWidget'
import { loadPortfolio } from '@/services/portfolio'
import { checkGenesis, fetchCirclePayments } from '@/services/solana'
import {
  loadCircles,
  loadSettingsHeadless,
  loadSnapshot,
  loadWalletAddress,
  saveSnapshot,
  WidgetSnapshot,
} from '@/services/storage'
import { CoinGeckoClient } from '@/services/coingecko'
import { currentRound, nextCircleEvent, potUsd } from '@/lib/circle/rounds'
import { potSummary } from '@/lib/circle/ledger'
import { Circle, circlesOn } from '@/lib/circle/types'
import { changeLabel, formatUsd, SimplePrice, usd24hChange, usdPrice } from '@/lib/pricing'
import { coingeckoIdsFor } from '@/lib/tokens'
import { widgetCoinOf } from '@/lib/settings'
import { downsample } from '@/lib/widget-svg'

export const WIDGET_NAME = 'OrbitWidget'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const shortDate = (d: Date) => `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`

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

/** "Family payout $40.00/$60.00 · now $40.62": the current round's payout in USD, collected vs live value. */
export async function potLine(circle: Circle, prices: SimplePrice): Promise<string> {
  return (await circleTile(circle, prices)).legacy
}

/** The widget's Circle tile: collected so far this round against the round's total payout. */
export async function circleTile(circle: Circle, prices: SimplePrice) {
  if (circle.members.length < 2)
    return { line: 'Waiting for members', progress: 0, legacy: `${circle.name}: waiting for members` }
  const round = currentRound(circle).round
  const payments = (await fetchCirclePayments(circle)).filter((p) => p.round === round)
  const s = potSummary(payments, potUsd(circle), prices)
  const now = s.currentUsd !== null && s.contributedUsd > 0 ? ` · now ${formatUsd(s.currentUsd)}` : ''
  return {
    line: `${formatUsd(s.contributedUsd)} of ${formatUsd(s.targetUsd)} · round ${round}`,
    progress: s.targetUsd > 0 ? s.contributedUsd / s.targetUsd : 0,
    legacy: `${circle.name} payout ${formatUsd(s.contributedUsd)}/${formatUsd(s.targetUsd)}${now}`,
  }
}

/** Gathers fresh values into a snapshot. Every step is best-effort; old values are kept on failure. */
export async function buildSnapshot(): Promise<WidgetSnapshot> {
  const [settings, address, allCircles, prev] = await Promise.all([
    loadSettingsHeadless(),
    loadWalletAddress(),
    loadCircles(),
    loadSnapshot(),
  ])
  const network = settings.network
  // Only the Circles of the network Orbit is on (Main or Test).
  const circles = circlesOn(allCircles, network)
  const coin = widgetCoinOf(settings.widgetCoin)
  const snap: WidgetSnapshot = prev ?? {
    updatedAt: 0,
    walletValue: null,
    skrPrice: null,
    skrChange: null,
    nextEvent: null,
    potValue: null,
    genesis: false,
  }
  // A different coin (or the old SKR-only snapshot): never show the previous coin's numbers.
  if ((snap.coinId ?? 'seeker') !== coin.id) {
    snap.skrPrice = null
    snap.skrChange = null
    snap.skrChart = null
  }
  // Switched network: the old balance and Circle belong to the other one.
  if ((snap.network ?? 'mainnet') !== network) {
    snap.walletValue = null
    snap.walletChange = null
    snap.walletUp = null
    snap.nextEvent = null
    snap.potValue = null
    snap.circleName = null
    snap.circleLine = null
    snap.circleProgress = null
  }
  snap.coinId = coin.id
  snap.coinSymbol = coin.symbol
  snap.coinName = coin.name
  snap.showBalance = settings.widgetShowBalance
  snap.showCircle = settings.widgetShowCircle
  snap.network = network
  const cg = new CoinGeckoClient(settings.proxyUrl)
  let prices: SimplePrice = {}
  try {
    prices = await cg.simplePrice([...new Set([coin.id, ...coingeckoIdsFor(network)])])
    const p = usdPrice(prices, coin.id)
    if (p !== null) snap.skrPrice = formatUsd(p)
    snap.skrChange = usd24hChange(prices, coin.id)
  } catch {}
  try {
    const chart = await cg.marketChart(coin.id, 7)
    const pts = downsample(
      chart.prices.map((p) => p[1]),
      48,
    )
    if (pts.length >= 2) snap.skrChart = pts
  } catch {}
  if (address) {
    try {
      const pf = await loadPortfolio(address, settings.proxyUrl, network)
      snap.walletValue = formatUsd(pf.totalUsd)
      snap.walletChange = pf.totalUsd > 0 ? changeLabel(pf.change24hUsd, pf.change24hPct) : null
      snap.walletUp = pf.change24hUsd >= 0
    } catch {}
    const ev = nextCircleEvent(circles, address)
    snap.nextEvent = ev
      ? ev.kind === 'collect'
        ? `You collect ${formatUsd(ev.amountUsd)} on ${shortDate(ev.date)}`
        : `Pay ${formatUsd(ev.amountUsd)} by ${shortDate(ev.date)}`
      : null
    const circle = pickCircle(circles, address)
    if (circle) {
      const tile = await circleTile(circle, prices).catch(() => null)
      if (tile) {
        snap.potValue = tile.legacy
        snap.circleName = circle.name
        snap.circleLine = tile.line
        snap.circleProgress = tile.progress
      }
    } else {
      snap.potValue = null
      snap.circleName = null
      snap.circleLine = null
      snap.circleProgress = null
    }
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

/** Rebuilds the snapshot and redraws every placed Orbit widget at its own size. */
export async function refreshWidget() {
  const snap = await buildSnapshot()
  await requestWidgetUpdate({
    widgetName: WIDGET_NAME,
    renderWidget: (info) =>
      React.createElement(OrbitWidget, { snapshot: snap, width: info.width, height: info.height }),
  }).catch(() => {})
  return snap
}
