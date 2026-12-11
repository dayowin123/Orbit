import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'
import { appUrl } from '@/lib/deeplink'
import { balanceIncreases, makeSnapshot, receivedNotice, SOL_KEY } from '@/lib/balances'
import { KNOWN_MINT_IDS } from '@/lib/config'
import { getConnection, getHoldings } from './solana'
import { loadBalanceSnapshot, loadSettings, loadWalletAddress, saveBalanceSnapshot } from './storage'

/**
 * "Money received": reads the connected wallet's SOL and SPL token balances (same RPC read as the
 * Wallet card) and notifies on any increase, from any sender. Runs from the background task and
 * whenever Teza8 comes to the front. Not tied to the smart nudge cap or quiet hours.
 */
export const MONEY_CHANNEL = 'money'
/** At most this many alerts per check (an airdrop of many tokens should not flood the shade). */
const MAX_PER_CHECK = 3

let running: Promise<number> | null = null

export function checkMoneyReceived(): Promise<number> {
  if (running) return running
  running = run().finally(() => {
    running = null
  })
  return running
}

async function run(): Promise<number> {
  const owner = await loadWalletAddress()
  if (!owner) return 0
  const { sol, tokens } = await getHoldings(getConnection(), owner)
  const next = makeSnapshot(
    owner,
    Math.round(sol * 1e9),
    // NFTs and other 0-decimal tokens (Genesis token, collectibles) are not money
    tokens.filter((t) => t.decimals > 0),
  )
  const prev = await loadBalanceSnapshot()
  const increases = balanceIncreases(prev, next)
  await saveBalanceSnapshot(next)
  const settings = await loadSettings()
  if (!settings.moneyAlerts || !increases.length) return 0
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(MONEY_CHANNEL, {
      name: 'Money received',
      // eslint-disable-next-line import/namespace -- enum is re-exported at runtime; the resolver misses it
      importance: Notifications.AndroidImportance.HIGH,
    }).catch(() => {})
  }
  let shown = 0
  for (const inc of increases.slice(0, MAX_PER_CHECK)) {
    const symbol = inc.key === SOL_KEY ? 'SOL' : (KNOWN_MINT_IDS[inc.key]?.symbol ?? `${inc.key.slice(0, 4)}…`)
    const msg = receivedNotice(inc, symbol)
    await Notifications.scheduleNotificationAsync({
      content: { title: msg.title, body: msg.body, data: { url: appUrl('profile') } },
      trigger: Platform.OS === 'android' ? { channelId: MONEY_CHANNEL } : null,
    }).catch(() => {})
    shown++
  }
  return shown
}
