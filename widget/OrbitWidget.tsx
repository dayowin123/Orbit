'use no memo'
// The React Compiler (app.json experiments.reactCompiler) turns components into hook-using
// functions. react-native-android-widget calls widget components as plain functions outside
// React, so a compiled widget throws "Invalid hook call" and the home-screen widget draws
// nothing. This directive keeps the compiler away from this file.
import React from 'react'
import { FlexWidget, SvgWidget, TextWidget } from 'react-native-android-widget'
import type { FlexWidgetStyle } from 'react-native-android-widget'
import type { WidgetSnapshot } from '@/services/storage'
import { ORBIT_LOGO_SVG, progressSvg, sparklineSvg } from '@/lib/widget-svg'
import { chartWidthFor, widgetLayout } from '@/lib/widget-layout'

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

const CHART_H = 50

function time(ms: number) {
  if (!ms) return ''
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/**
 * Home-screen widget, resizable from 2x1 up. The launcher's size picks the layout:
 *  - small:  the coin's price and 24h change
 *  - medium: adds its 7-day CoinGecko chart
 *  - large:  adds the wallet balance and the user's Circle (each can be switched off in Settings)
 * The coin is chosen in Settings > Home screen (SKR by default). Data comes from a cached snapshot
 * so drawing never waits on the network.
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
  const symbol = s?.coinSymbol ?? 'SKR'
  const coinName = s?.coinName ?? 'Seeker'
  const test = s?.network === 'devnet'
  const change = s?.skrChange
  const hasChange = typeof change === 'number' && Number.isFinite(change)
  const up = !hasChange || (change as number) >= 0
  const chartColor = hasChange ? (up ? GREEN : RED) : ACCENT
  const changeText = hasChange ? `${up ? '▲' : '▼'} ${Math.abs(change as number).toFixed(2)}%` : '24h —'
  const changeBadge = (
    <TextWidget
      text={` ${changeText} `}
      style={{
        fontSize: 10,
        color: hasChange ? (up ? GREEN : RED) : MUTED,
        backgroundColor: hasChange ? (up ? GREEN_BG : RED_BG) : PANEL,
        borderRadius: 6,
        paddingHorizontal: 4,
        paddingVertical: 1,
        fontFamily: MEDIUM,
      }}
    />
  )
  const frame: FlexWidgetStyle = {
    height: 'match_parent',
    width: 'match_parent',
    backgroundColor: BG as FlexWidgetStyle['backgroundColor'],
    borderRadius: 22,
    flexDirection: 'column',
  }

  if (layout === 'small') {
    // 2x1: logo + symbol, price, change. Everything on one or two short lines.
    return (
      <FlexWidget
        clickAction="OPEN_APP"
        style={{ ...frame, paddingHorizontal: 12, paddingVertical: 6, justifyContent: 'center' }}
      >
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent' }}>
          <SvgWidget svg={ORBIT_LOGO_SVG} style={{ width: 14, height: 14 }} />
          <TextWidget
            text={` ${symbol}${test ? ' · TEST' : ''}`}
            style={{ fontSize: 10, color: test ? AMBER : MUTED, fontFamily: MEDIUM }}
            maxLines={1}
          />
        </FlexWidget>
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent' }}>
          <TextWidget
            text={`${s?.skrPrice ?? '—'} `}
            style={{ fontSize: 16, color: TEXT, fontFamily: SEMIBOLD }}
            maxLines={1}
            truncate="END"
          />
          {changeBadge}
        </FlexWidget>
      </FlexWidget>
    )
  }

  const chartW = chartWidthFor(width ?? 0, layout)
  const header = (
    <FlexWidget
      style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: 'match_parent' }}
    >
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
        <SvgWidget svg={ORBIT_LOGO_SVG} style={{ width: 20, height: 20 }} />
        <TextWidget text="  Orbit" style={{ fontSize: 13, color: TEXT, fontFamily: SEMIBOLD }} />
      </FlexWidget>
      <TextWidget
        text={
          test ? 'Test network' : s?.genesis ? 'Seeker Genesis' : s?.updatedAt ? `Updated ${time(s.updatedAt)}` : ' '
        }
        style={{ fontSize: 10, color: test || s?.genesis ? AMBER : MUTED, fontFamily: MEDIUM }}
      />
    </FlexWidget>
  )
  const price = (
    <FlexWidget style={{ flexDirection: 'column' }}>
      <TextWidget text={`${symbol} · ${coinName}`} style={{ fontSize: 10, color: MUTED, fontFamily: MEDIUM }} />
      <TextWidget text={s?.skrPrice ?? '—'} style={{ fontSize: 22, color: TEXT, fontFamily: SEMIBOLD }} maxLines={1} />
      {changeBadge}
    </FlexWidget>
  )
  const chart = (
    <FlexWidget style={{ flexDirection: 'column', alignItems: 'flex-end' }}>
      <SvgWidget
        svg={sparklineSvg(s?.skrChart ?? [], chartW, CHART_H, chartColor)}
        style={{ width: chartW, height: CHART_H }}
      />
      <TextWidget text="7D" style={{ fontSize: 9, color: MUTED, fontFamily: REGULAR }} />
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

  if (layout === 'medium') {
    return (
      <FlexWidget clickAction="OPEN_APP" style={{ ...frame, padding: 14, justifyContent: 'space-between' }}>
        {header}
        {price}
        {chart}
        {attribution}
      </FlexWidget>
    )
  }

  const showBalance = s?.showBalance !== false
  const showCircle = s?.showCircle !== false
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...frame, padding: 14, justifyContent: 'space-between' }}>
      {header}

      {/* Price + 7-day chart */}
      <FlexWidget
        style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: 'match_parent' }}
      >
        {price}
        {chart}
      </FlexWidget>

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
                padding: 8,
                marginRight: showCircle ? 6 : 0,
              }}
            >
              <TextWidget text="BALANCE" style={{ fontSize: 9, color: MUTED, fontFamily: MEDIUM }} />
              <TextWidget
                text={s?.walletValue ?? 'Connect wallet'}
                style={{ fontSize: 15, color: TEXT, fontFamily: SEMIBOLD }}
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
              style={{ flex: 1, flexDirection: 'column', backgroundColor: PANEL, borderRadius: 12, padding: 8 }}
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
