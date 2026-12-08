import { useEffect, useState } from 'react'
import { Keyboard, Platform } from 'react-native'

/**
 * Height the on-screen keyboard covers, minus `offset` (e.g. the tab bar it slides over).
 * Android apps are edge-to-edge, so the window no longer resizes for the keyboard; screens with
 * an input at the bottom add this as bottom padding to keep the input visible above the keyboard.
 */
export function useKeyboardInset(offset = 0): number {
  const [height, setHeight] = useState(0)
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    const show = Keyboard.addListener(showEvt, (e) => setHeight(e.endCoordinates?.height ?? 0))
    const hide = Keyboard.addListener(hideEvt, () => setHeight(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  return Math.max(0, height - offset)
}
