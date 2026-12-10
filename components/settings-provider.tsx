import React, { createContext, PropsWithChildren, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { DEFAULT_SETTINGS, loadSettings, saveSettings, Settings } from '@/services/storage'

interface Ctx {
  settings: Settings
  ready: boolean
  /** Applies a change and resolves once it is saved (so the widget can redraw from storage). */
  update: (patch: Partial<Settings>) => Promise<void>
}

const SettingsContext = createContext<Ctx>({ settings: DEFAULT_SETTINGS, ready: false, update: async () => {} })

export function SettingsProvider({ children }: PropsWithChildren) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [ready, setReady] = useState(false)
  const current = useRef<Settings>(DEFAULT_SETTINGS)
  useEffect(() => {
    loadSettings().then((s) => {
      current.current = s
      setSettings(s)
      setReady(true)
    })
  }, [])
  const update = useCallback(async (patch: Partial<Settings>) => {
    const next = { ...current.current, ...patch }
    current.current = next
    setSettings(next)
    await saveSettings(next).catch(() => {})
  }, [])
  return <SettingsContext.Provider value={{ settings, ready, update }}>{children}</SettingsContext.Provider>
}

export const useSettings = () => useContext(SettingsContext)
