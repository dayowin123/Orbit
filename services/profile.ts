import { useCallback } from 'react'
import { useSettings } from '@/components/settings-provider'
import { resolveAvatar } from '@/lib/avatars'
import { cleanName } from '@/lib/settings'
import { useWalletAddress } from './hooks'

/** The user's name and avatar (stored on this phone only). */
export function useProfile() {
  const { settings, update, ready } = useSettings()
  const address = useWalletAddress()
  const setName = useCallback(
    (n: string, avatar?: number) =>
      update({ name: cleanName(n), namePrompted: true, ...(avatar !== undefined ? { avatarId: avatar } : {}) }),
    [update],
  )
  const setAvatar = useCallback((id: number | null) => update({ avatarId: id }), [update])
  const skipNamePrompt = useCallback(
    (avatar?: number) => update({ namePrompted: true, ...(avatar !== undefined ? { avatarId: avatar } : {}) }),
    [update],
  )
  return {
    ready,
    name: settings.name,
    chosenAvatar: settings.avatarId,
    avatar: resolveAvatar(settings.avatarId, address),
    address,
    needsNamePrompt: ready && !settings.namePrompted,
    setName,
    setAvatar,
    skipNamePrompt,
  }
}
