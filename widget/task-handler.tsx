'use no memo'
import React from 'react'
import type { WidgetTaskHandlerProps } from 'react-native-android-widget'
import { OrbitWidget } from './OrbitWidget'
import { buildSnapshot } from './update'
import { loadSnapshot, type WidgetSnapshot } from '@/services/storage'

/**
 * Runs headless when Android asks the widget to draw. It always draws something first (the
 * cached snapshot, or a placeholder) before any network work, and every step is guarded,
 * so an AsyncStorage, RPC or CoinGecko error can never leave the widget blank.
 */
async function cached(): Promise<WidgetSnapshot | null> {
  try {
    return await loadSnapshot()
  } catch {
    return null
  }
}

async function fresh(): Promise<WidgetSnapshot | null> {
  try {
    return await buildSnapshot()
  } catch {
    return null
  }
}

function draw(props: WidgetTaskHandlerProps, snapshot: WidgetSnapshot | null) {
  try {
    // The launcher's size for this widget picks the layout (small, medium or large).
    props.renderWidget(
      <OrbitWidget snapshot={snapshot} width={props.widgetInfo?.width} height={props.widgetInfo?.height} />,
    )
  } catch (e) {
    console.warn('[widget] render failed', e)
  }
}

export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_RESIZED':
    case 'WIDGET_UPDATE': {
      // 1. Placeholder immediately, 2. cached values, 3. fresh values when they arrive.
      draw(props, null)
      const old = await cached()
      if (old) draw(props, old)
      const next = await fresh()
      if (next) draw(props, next)
      break
    }
    case 'WIDGET_CLICK':
      // OPEN_APP / OPEN_URI are handled natively; redraw so the widget never goes blank after a tap.
      draw(props, await cached())
      break
    default:
      break
  }
}
