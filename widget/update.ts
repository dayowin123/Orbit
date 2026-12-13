import React from 'react'
import { requestWidgetUpdate } from 'react-native-android-widget'
import { Teza8Widget } from './Teza8Widget'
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
import { changeLabel, formatUsd, SimplePrice } from '@/lib/pricing'
import { coingeckoIdsFor } from '@/lib/tokens'
import { coinRowsFrom, nextRotation, simplePriceFrom, WIDGET_COINS } from '@/lib/widget-layout'
import { downsample } from '@/lib/widget-svg'

export const WIDGET_NAME = 'Teza8Widget'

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
  // Snapshots from the build with a coin picker may hold another coin's price and chart under skr*.
  const old = snap as WidgetSnapshot & { coinId?: string; coinSymbol?: string; coinName?: string; network?: string }
  if (old.coinId !== undefined && old.coinId !== 'seeker') {
    snap.skrPrice = null
    snap.skrChange = null
    snap.skrChart = null
  }
  delete old.coinId
  delete old.coinSymbol
  delete old.coinName
  delete old.network
  // The balance and Circle tiles are always shown (no switches since round 13).
  snap.showBalance = true
  snap.showCircle = true
  // The small widget shows the next coin of SKR, SOL, BTC, ETH on every update.
  snap.rotation = nextRotation(prev?.rotation)
  const cg = new CoinGeckoClient(settings.proxyUrl)
  let prices: SimplePrice = {}
  try {
    // One request for every widget coin (price, 24h change, SKR's 7-day line) and the payable
    // tokens the Circle tile prices payments with, so the widget stays well inside rate limits.
    const rows = await cg.markets([...WIDGET_COINS.map((c) => c.id), ...coingeckoIdsFor()])
    prices = simplePriceFrom(rows) as SimplePrice
    snap.coins = coinRowsFrom(rows, snap.coins, formatUsd)
    const skr = snap.coins.find((c) => c.id === 'seeker')
    snap.skrPrice = skr?.price ?? snap.skrPrice
    snap.skrChange = skr?.change ?? snap.skrChange
    const line = rows.find((r) => r.id === 'seeker')?.sparkline_in_7d?.price ?? []
    const pts = downsample(
      line.filter((v) => typeof v === 'number' && Number.isFinite(v)),
      48,
    )
    if (pts.length >= 2) snap.skrChart = pts
  } catch {}
  if (address) {
    try {
      const pf = await loadPortfolio(address, settings.proxyUrl)
      snap.walletValue = formatUsd(pf.totalUsd)
      snap.walletChange = pf.totalUsd > 0 ? changeLabel(pf.change24hUsd, pf.change24hPct) : null
      snap.walletUp = pf.change24hUsd >= 0
    } catch {}
    const ev = nextCircleEvent(circles, address)
    snap.nextEvent = !ev
      ? null
      : !(ev.amountUsd > 0)
        ? `No contribution set · ${shortDate(ev.date)}`
        : ev.kind === 'collect'
          ? `You collect ${formatUsd(ev.amountUsd)} on ${shortDate(ev.date)}`
          : `Pay ${formatUsd(ev.amountUsd)} by ${shortDate(ev.date)}`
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

/** Rebuilds the snapshot and redraws every placed Teza8 widget at its own size. */
export async function refreshWidget() {
  const snap = await buildSnapshot()
  await requestWidgetUpdate({
    widgetName: WIDGET_NAME,
    renderWidget: (info) =>
      React.createElement(Teza8Widget, { snapshot: snap, width: info.width, height: info.height }),
  }).catch(() => {})
  return snap
}
