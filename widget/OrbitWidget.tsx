'use no memo'
// The React Compiler (app.json experiments.reactCompiler) turns components into hook-using
// functions. react-native-android-widget calls widget components as plain functions outside
// React, so a compiled widget throws "Invalid hook call" and the home-screen widget draws
// nothing. This directive keeps the compiler away from this file.
import React from 'react'
import { FlexWidget, SvgWidget, TextWidget } from 'react-native-android-widget'
import type { FlexWidgetStyle, TextWidgetStyle } from 'react-native-android-widget'
import type { WidgetSnapshot } from '@/services/storage'
import { ORBIT_LOGO_SVG, progressSvg, sparklineSvg } from '@/lib/widget-svg'
import {
  chartWidthFor,
  coinsForLayout,
  rotationIndex,
  SMALL_ROTATION,
  WidgetCoinRow,
  widgetLayout,
  widgetSymbol,
} from '@/lib/widget-layout'

// Solid colours only: no transparency, so the widget is visible on any wallpaper or launcher.
const BG = '#0B0C0E'
const PANEL = '#15171C'
const LINE = '#23262D'
const MUTED = '#8C9099'
const TEXT = '#ECEDEF'
const ACCENT = '#4F7CFF'
const GREEN = '#2EBD6B'
const GREEN_BG = '#12301F'
const RED = '#EF5350'
const RED_BG = '#3A1A1C'
const AMBER = '#E0A33B'
// Bundled Inter, copied into the APK's assets/fonts by the widget config plugin (app.json "fonts").
const REGULAR = 'Inter_400Regular'
const MEDIUM = 'Inter_500Medium'
const SEMIBOLD = 'Inter_600SemiBold'

const MINI_CHART_H = 14

function time(ms: number) {
  if (!ms) return ''
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** The snapshot's coin rows; a snapshot from an older build only has SKR (skr*), if that. */
function rowsOf(s: WidgetSnapshot | null): WidgetCoinRow[] {
  if (s?.coins?.length) return s.coins
  const legacyCoin = (s as { coinId?: string } | null)?.coinId
  if (!s || (legacyCoin !== undefined && legacyCoin !== 'seeker')) return []
  return [{ id: 'seeker', symbol: 'SKR', price: s.skrPrice, change: s.skrChange }]
}

function changeParts(change: number | null | undefined) {
  const has = typeof change === 'number' && Number.isFinite(change)
  const up = !has || (change as number) >= 0
  return {
    has,
    up,
    text: has ? `${up ? '▲' : '▼'} ${Math.abs(change as number).toFixed(2)}%` : '24h —',
    color: has ? (up ? GREEN : RED) : MUTED,
    bg: has ? (up ? GREEN_BG : RED_BG) : PANEL,
  }
}

function ChangeBadge({ change, size = 10 }: { change: number | null | undefined; size?: number }) {
  const c = changeParts(change)
  return (
    <TextWidget
      text={` ${c.text} `}
      style={{
        fontSize: size,
        color: c.color as TextWidgetStyle['color'],
        backgroundColor: c.bg as FlexWidgetStyle['backgroundColor'],
        borderRadius: 6,
        paddingHorizontal: 4,
        paddingVertical: 1,
        fontFamily: MEDIUM,
      }}
    />
  )
}

/** One compact coin line: symbol, price, optional 7-day mini chart, 24h change. */
function CoinLine({ row, chart, chartW }: { row: WidgetCoinRow; chart?: number[] | null; chartW?: number }) {
  const c = changeParts(row.change)
  return (
    <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent' }}>
      <TextWidget
        text={row.symbol}
        style={{ width: 34, fontSize: 11, color: MUTED, fontFamily: MEDIUM }}
        maxLines={1}
      />
      <FlexWidget style={{ flex: 1 }}>
        <TextWidget
          text={row.price ?? '—'}
          style={{ fontSize: 12, color: TEXT, fontFamily: SEMIBOLD }}
          maxLines={1}
          truncate="END"
        />
      </FlexWidget>
      {chartW && chart && chart.length >= 2 ? (
        <SvgWidget
          svg={sparklineSvg(chart, chartW, MINI_CHART_H, c.has ? c.color : ACCENT)}
          style={{ width: chartW, height: MINI_CHART_H, marginRight: 4 }}
        />
      ) : null}
      <ChangeBadge change={row.change} size={9} />
    </FlexWidget>
  )
}

/**
 * Home-screen widget, resizable from 2x1 up. The launcher's size picks the layout:
 *  - small:  one coin at a time (SKR, SOL, BTC, ETH, the next one on each update) with dots showing which
 *  - medium: SKR, SOL and BTC with price and 24h change, and SKR's 7-day mini chart when it fits
 *  - large:  SKR, SOL, BTC, ETH and JUP, plus the wallet balance and Circle tiles (each can be switched
 *            off in Settings > Home screen)
 * Data comes from a cached snapshot so drawing never waits on the network.
 */
export function OrbitWidget({
  snapshot,
  width,
  height,
}: {
  snapshot: WidgetSnapshot | null
  width?: number
  height?: number
}) {
  'use no memo'
  const s = snapshot
  const layout = widgetLayout(width ?? 0, height ?? 0)
  const all = rowsOf(s)
  const rowFor = (id: string): WidgetCoinRow =>
    all.find((r) => r.id === id) ?? { id, symbol: widgetSymbol(id), price: null, change: null }
  const frame: FlexWidgetStyle = {
    height: 'match_parent',
    width: 'match_parent',
    backgroundColor: BG as FlexWidgetStyle['backgroundColor'],
    borderRadius: 22,
    flexDirection: 'column',
  }

  if (layout === 'small') {
    // 2x1: one rotating coin. Logo + symbol + position dots, then price and change.
    const index = rotationIndex(s?.rotation)
    const row = rowFor(coinsForLayout('small', index)[0])
    return (
      <FlexWidget
        clickAction="OPEN_APP"
        style={{ ...frame, paddingHorizontal: 12, paddingVertical: 6, justifyContent: 'center' }}
      >
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent' }}>
          <SvgWidget svg={ORBIT_LOGO_SVG} style={{ width: 14, height: 14 }} />
          <TextWidget
            text={` ${row.symbol}  `}
            style={{ fontSize: 10, color: TEXT, fontFamily: SEMIBOLD }}
            maxLines={1}
          />
          <TextWidget
            text={SMALL_ROTATION.map((_, i) => (i === index ? '●' : '○')).join('')}
            style={{ fontSize: 6, color: MUTED, fontFamily: REGULAR, letterSpacing: 0.2 }}
            maxLines={1}
          />
        </FlexWidget>
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent' }}>
          <TextWidget
            text={`${row.price ?? '—'} `}
            style={{ fontSize: 16, color: TEXT, fontFamily: SEMIBOLD }}
            maxLines={1}
            truncate="END"
          />
          <ChangeBadge change={row.change} />
        </FlexWidget>
      </FlexWidget>
    )
  }

  const header = (
    <FlexWidget
      style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: 'match_parent' }}
    >
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
        <SvgWidget svg={ORBIT_LOGO_SVG} style={{ width: 18, height: 18 }} />
        <TextWidget text="  Orbit" style={{ fontSize: 12, color: TEXT, fontFamily: SEMIBOLD }} />
      </FlexWidget>
      <TextWidget
        text={s?.genesis ? 'Seeker Genesis' : s?.updatedAt ? `Updated ${time(s.updatedAt)}` : ' '}
        style={{ fontSize: 9, color: s?.genesis ? AMBER : MUTED, fontFamily: MEDIUM }}
      />
    </FlexWidget>
  )
  const attribution = (
    <TextWidget
      text="Price data by CoinGecko"
      clickAction="OPEN_URI"
      clickActionData={{ uri: 'https://www.coingecko.com?utm_source=orbit&utm_medium=referral' }}
      style={{ fontSize: 9, color: MUTED, fontFamily: REGULAR }}
    />
  )
  const chartW = chartWidthFor(width ?? 0, layout)
  const list = (
    <FlexWidget style={{ flexDirection: 'column', width: 'match_parent' }}>
      {coinsForLayout(layout).map((id, i) => (
        <FlexWidget key={id} style={{ width: 'match_parent', marginTop: i ? 2 : 0 }}>
          <CoinLine
            row={rowFor(id)}
            chart={id === 'seeker' ? s?.skrChart : null}
            chartW={id === 'seeker' ? chartW : 0}
          />
        </FlexWidget>
      ))}
    </FlexWidget>
  )

  if (layout === 'medium') {
    return (
      <FlexWidget clickAction="OPEN_APP" style={{ ...frame, padding: 12, justifyContent: 'space-between' }}>
        {header}
        {list}
        {attribution}
      </FlexWidget>
    )
  }

  const showBalance = s?.showBalance !== false
  const showCircle = s?.showCircle !== false
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...frame, padding: 12, justifyContent: 'space-between' }}>
      {header}

      {/* SKR, SOL, BTC, ETH, JUP */}
      {list}

      {/* Balance + Circle tiles (each optional) */}
      {showBalance || showCircle ? (
        <FlexWidget style={{ flexDirection: 'row', width: 'match_parent' }}>
          {showBalance ? (
            <FlexWidget
              style={{
                flex: 1,
                flexDirection: 'column',
                backgroundColor: PANEL,
                borderRadius: 12,
                padding: 6,
                marginRight: showCircle ? 6 : 0,
              }}
            >
              <TextWidget text="BALANCE" style={{ fontSize: 9, color: MUTED, fontFamily: MEDIUM }} />
              <TextWidget
                text={s?.walletValue ?? 'Connect wallet'}
                style={{ fontSize: 13, color: TEXT, fontFamily: SEMIBOLD }}
                maxLines={1}
                truncate="END"
              />
              <TextWidget
                text={s?.walletChange ?? ' '}
                style={{ fontSize: 10, color: s?.walletUp === false ? RED : GREEN, fontFamily: REGULAR }}
                maxLines={1}
                truncate="END"
              />
            </FlexWidget>
          ) : null}
          {showCircle ? (
            <FlexWidget
              style={{ flex: 1, flexDirection: 'column', backgroundColor: PANEL, borderRadius: 12, padding: 6 }}
            >
              <TextWidget
                text={s?.circleName ? `CIRCLE · ${s.circleName.toUpperCase()}` : 'CIRCLE'}
                style={{ fontSize: 9, color: MUTED, fontFamily: MEDIUM }}
                maxLines={1}
                truncate="END"
              />
              <TextWidget
                text={s?.circleLine ?? 'No Circle yet'}
                style={{ fontSize: 11, color: TEXT, fontFamily: MEDIUM }}
                maxLines={1}
                truncate="END"
              />
              <SvgWidget
                svg={progressSvg(s?.circleProgress ?? 0, 120, 5, ACCENT, LINE)}
                style={{ width: 120, height: 5, marginTop: 3, marginBottom: 3 }}
              />
              <TextWidget
                text={s?.nextEvent ?? 'Nothing due'}
                style={{ fontSize: 9, color: MUTED, fontFamily: REGULAR }}
                maxLines={1}
                truncate="END"
              />
            </FlexWidget>
          ) : null}
        </FlexWidget>
      ) : null}

      {attribution}
    </FlexWidget>
  )
}
