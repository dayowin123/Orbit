import { useEffect, useState } from 'react'
import { Keyboard, Platform } from 'react-native'

type Listener = () => void
const focusListeners = new Set<Listener>()

/** Called by every app TextInput when it gains focus, so the screen can scroll it into view. */
export function emitInputFocus() {
  for (const l of focusListeners) l()
}
export function onInputFocus(l: Listener) {
  focusListeners.add(l)
  return () => {
    focusListeners.delete(l)
  }
}

export interface KeyboardState {
  /** Height the keyboard covers (0 when hidden). */
  height: number
  /** Top edge of the keyboard in window coordinates (null when hidden). */
  top: number | null
}

/**
 * Live keyboard size. Android apps are edge-to-edge, so the window no longer resizes for the
 * keyboard; screens use this to pad their content and keep the focused field above it.
 */
export function useKeyboard(): KeyboardState {
  const [state, setState] = useState<KeyboardState>({ height: 0, top: null })
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    const show = Keyboard.addListener(showEvt, (e) =>
      setState({ height: e.endCoordinates?.height ?? 0, top: e.endCoordinates?.screenY ?? null }),
    )
    const hide = Keyboard.addListener(hideEvt, () => setState({ height: 0, top: null }))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  return state
}

/** Height the on-screen keyboard covers, minus `offset` (e.g. the tab bar it slides over). */
export function useKeyboardInset(offset = 0): number {
  return Math.max(0, useKeyboard().height - offset)
}
