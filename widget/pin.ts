// Teza8
import { requestPinWidget as pin } from 'react-native-android-widget'
import { WIDGET_NAME } from './update'

/** Asks the launcher to pin the Teza8 widget (Android 8+ launchers that support it). */
export async function requestPinWidget() {
  const ok = await pin({ widgetName: WIDGET_NAME })
  if (!ok) throw new Error('Launcher does not support pinning')
}
