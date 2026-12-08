'use no memo'
// The React Compiler (app.json experiments.reactCompiler) turns components into hook-using
// functions. react-native-android-widget calls widget components as plain functions outside
// React, so a compiled widget throws "Invalid hook call" and the home-screen widget draws
// nothing. This directive keeps the compiler away from this file.
import React from 'react'
import { FlexWidget, SvgWidget, TextWidget } from 'react-native-android-widget'
import type { WidgetSnapshot } from '@/services/storage'
import { ORBIT_LOGO_SVG, progressSvg, sparklineSvg } from '@/lib/widget-svg'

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

const CHART_W = 150
const CHART_H = 50

function time(ms: number) {
  if (!ms) return ''
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/**
 * Home-screen widget: SKR price with its 7-day CoinGecko chart, wallet balance and the user's
 * Circle (collected so far this round, next payment). Data comes from a cached snapshot so
 * drawing never waits on the network.
 */
export function OrbitWidget({ snapshot }: { snapshot: WidgetSnapshot | null }) {
  'use no memo'
  const s = snapshot
  const change = s?.skrChange
  const hasChange = typeof change === 'number' && Number.isFinite(change)
  const up = !hasChange || (change as number) >= 0
  const chartColor = hasChange ? (up ? GREEN : RED) : ACCENT
  const changeText = hasChange ? `${up ? '▲' : '▼'} ${Math.abs(change as number).toFixed(2)}%` : '24h —'
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        height: 'match_parent',
        width: 'match_parent',
        backgroundColor: BG,
        borderRadius: 22,
        padding: 14,
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}
    >
      {/* Header */}
      <FlexWidget
        style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: 'match_parent' }}
      >
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
          <SvgWidget svg={ORBIT_LOGO_SVG} style={{ width: 20, height: 20 }} />
          <TextWidget text="  Orbit" style={{ fontSize: 13, color: TEXT, fontFamily: SEMIBOLD }} />
        </FlexWidget>
        <TextWidget
          text={s?.genesis ? 'Seeker Genesis' : s?.updatedAt ? `Updated ${time(s.updatedAt)}` : ' '}
          style={{ fontSize: 10, color: s?.genesis ? AMBER : MUTED, fontFamily: MEDIUM }}
        />
      </FlexWidget>

      {/* SKR price + 7-day chart */}
      <FlexWidget
        style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: 'match_parent' }}
      >
        <FlexWidget style={{ flexDirection: 'column' }}>
          <TextWidget text="SKR · Seeker" style={{ fontSize: 10, color: MUTED, fontFamily: MEDIUM }} />
          <TextWidget
            text={s?.skrPrice ?? '—'}
            style={{ fontSize: 22, color: TEXT, fontFamily: SEMIBOLD }}
            maxLines={1}
          />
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
        </FlexWidget>
        <FlexWidget style={{ flexDirection: 'column', alignItems: 'flex-end' }}>
          <SvgWidget
            svg={sparklineSvg(s?.skrChart ?? [], CHART_W, CHART_H, chartColor)}
            style={{ width: CHART_W, height: CHART_H }}
          />
          <TextWidget text="7D" style={{ fontSize: 9, color: MUTED, fontFamily: REGULAR }} />
        </FlexWidget>
      </FlexWidget>

      {/* Balance + Circle tiles */}
      <FlexWidget style={{ flexDirection: 'row', width: 'match_parent' }}>
        <FlexWidget
          style={{
            flex: 1,
            flexDirection: 'column',
            backgroundColor: PANEL,
            borderRadius: 12,
            padding: 8,
            marginRight: 6,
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
        <FlexWidget style={{ flex: 1, flexDirection: 'column', backgroundColor: PANEL, borderRadius: 12, padding: 8 }}>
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
      </FlexWidget>

      <TextWidget
        text="Price data by CoinGecko"
        clickAction="OPEN_URI"
        clickActionData={{ uri: 'https://www.coingecko.com?utm_source=orbit&utm_medium=referral' }}
        style={{ fontSize: 9, color: MUTED, fontFamily: REGULAR }}
      />
    </FlexWidget>
  )
}
