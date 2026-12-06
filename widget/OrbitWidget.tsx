'use no memo'
// The React Compiler (app.json experiments.reactCompiler) turns components into hook-using
// functions. react-native-android-widget calls widget components as plain functions outside
// React, so a compiled widget throws "Invalid hook call" and the home-screen widget draws
// nothing. This directive keeps the compiler away from this file.
import React from 'react'
import { FlexWidget, TextWidget } from 'react-native-android-widget'
import type { WidgetSnapshot } from '@/services/storage'

// Solid colours only: no transparency, so the widget is visible on any wallpaper or launcher.
const BG = '#0B0C0E'
const MUTED = '#8C9099'
const TEXT = '#ECEDEF'
const ACCENT = '#4F7CFF'
const GREEN = '#2EBD6B'
const RED = '#EF5350'
const AMBER = '#E0A33B'
// Bundled Inter, copied into the APK's assets/fonts by the widget config plugin (app.json "fonts").
const REGULAR = 'Inter_400Regular'
const MEDIUM = 'Inter_500Medium'
const SEMIBOLD = 'Inter_600SemiBold'

/** Home-screen widget. Data comes from a cached snapshot so rendering never waits on the network. */
export function OrbitWidget({ snapshot }: { snapshot: WidgetSnapshot | null }) {
  'use no memo'
  const s = snapshot
  const change = s?.skrChange
  const changeText = typeof change === 'number' ? `  ${change >= 0 ? '+' : '−'}${Math.abs(change).toFixed(1)}%` : ''
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        height: 'match_parent',
        width: 'match_parent',
        backgroundColor: BG,
        borderRadius: 20,
        padding: 14,
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}
    >
      <FlexWidget style={{ flexDirection: 'row', justifyContent: 'space-between', width: 'match_parent' }}>
        <TextWidget text="Orbit" style={{ fontSize: 14, color: ACCENT, fontFamily: SEMIBOLD }} />
        {s?.genesis ? (
          <TextWidget text="Seeker Genesis" style={{ fontSize: 12, color: AMBER, fontFamily: MEDIUM }} />
        ) : (
          <TextWidget text=" " style={{ fontSize: 12, color: BG, fontFamily: REGULAR }} />
        )}
      </FlexWidget>
      <TextWidget
        text={s?.walletValue ?? 'Open Orbit to connect'}
        style={{ fontSize: 22, color: TEXT, fontFamily: SEMIBOLD }}
        maxLines={1}
        truncate="END"
      />
      {s?.walletChange ? (
        <TextWidget
          text={s.walletChange}
          style={{ fontSize: 12, color: s.walletUp === false ? RED : GREEN, fontFamily: REGULAR }}
          maxLines={1}
          truncate="END"
        />
      ) : null}
      <TextWidget
        text={`SKR ${s?.skrPrice ?? '—'}${changeText}`}
        style={{ fontSize: 13, color: TEXT, fontFamily: REGULAR }}
      />
      <TextWidget
        text={s?.potValue ?? 'No Circle pot yet'}
        style={{ fontSize: 12, color: TEXT, fontFamily: REGULAR }}
        maxLines={1}
        truncate="END"
      />
      <TextWidget
        text={s?.nextEvent ?? 'No Circle payments coming up'}
        style={{ fontSize: 12, color: MUTED, fontFamily: REGULAR }}
        maxLines={1}
        truncate="END"
      />
      <TextWidget
        text="Price data by CoinGecko"
        clickAction="OPEN_URI"
        clickActionData={{ uri: 'https://www.coingecko.com?utm_source=orbit&utm_medium=referral' }}
        style={{ fontSize: 10, color: MUTED, fontFamily: REGULAR }}
      />
    </FlexWidget>
  )
}
