import React, { createContext, PropsWithChildren, useCallback, useContext, useEffect, useState } from 'react'
import { DEFAULT_SETTINGS, loadSettings, saveSettings, Settings } from '@/services/storage'

interface Ctx {
  settings: Settings
  ready: boolean
  update: (patch: Partial<Settings>) => Promise<void>
}

const SettingsContext = createContext<Ctx>({ settings: DEFAULT_SETTINGS, ready: false, update: async () => {} })

export function SettingsProvider({ children }: PropsWithChildren) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    loadSettings().then((s) => {
      setSettings(s)
      setReady(true)
    })
  }, [])
  const update = useCallback(async (patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      saveSettings(next)
      return next
    })
  }, [])
  return <SettingsContext.Provider value={{ settings, ready, update }}>{children}</SettingsContext.Provider>
}

export const useSettings = () => useContext(SettingsContext)
