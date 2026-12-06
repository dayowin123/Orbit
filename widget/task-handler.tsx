import React from 'react'
import type { WidgetTaskHandlerProps } from 'react-native-android-widget'
import { OrbitWidget } from './OrbitWidget'
import { buildSnapshot } from './update'
import { loadSnapshot } from '@/services/storage'

export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_RESIZED': {
      props.renderWidget(<OrbitWidget snapshot={await loadSnapshot()} />)
      const fresh = await buildSnapshot().catch(() => null)
      if (fresh) props.renderWidget(<OrbitWidget snapshot={fresh} />)
      break
    }
    case 'WIDGET_UPDATE': {
      const fresh = await buildSnapshot().catch(() => loadSnapshot())
      props.renderWidget(<OrbitWidget snapshot={fresh} />)
      break
    }
    default:
      break
  }
}
