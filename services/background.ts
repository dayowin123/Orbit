import * as BackgroundTask from 'expo-background-task'
import { appUrl } from '@/lib/deeplink'
import * as TaskManager from 'expo-task-manager'
import { fetchCirclePayments } from './solana'
import { notifyNow } from './notifications'
import { loadCircles, loadLabels, loadSeenPayments, loadWalletAddress, saveSeenPayments } from './storage'
import { refreshWidget } from '@/widget/update'
import { checkAlerts } from './alerts'
import { planNudge } from './nudges'
import { syncCircles } from './circle-sync'
import { checkMoneyReceived } from './money-watch'
import { formatUsd } from '@/lib/pricing'
import { shouldRunCheck } from '@/lib/throttle'
import { checkNewPredictions } from './predict-watch'

export const BACKGROUND_TASK = 'orbit-circle-watch'

/**
 * Runs roughly every 30+ minutes (Android WorkManager decides). Checks each
 * Circle for new contributions, notifies "member paid", checks CoinGecko price
 * alerts, plans the next smart nudge and refreshes the widget.
 * Must be defined at module scope, so this file is imported from index.js.
 */
TaskManager.defineTask(BACKGROUND_TASK, async () => {
  try {
    // New Circles this wallet was added to, and members who joined, become notifications.
    await syncCircles(await loadWalletAddress()).catch(() => 0)
    await checkNewPayments().catch(() => 0)
    // "New prediction in Family: BTC in 5 min": open rounds in the user's Circles.
    await checkNewPredictions().catch(() => 0)
    // "+0.005 SOL just landed": any increase in the wallet's SOL or token balances.
    await checkMoneyReceived().catch(() => 0)
    await checkAlerts().catch(() => 0)
    // Smart nudges plan themselves at most every 3 h, whatever this task's interval.
    await planNudge().catch(() => null)
    await refreshWidget()
    return BackgroundTask.BackgroundTaskResult.Success
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed
  }
})

export async function checkNewPayments(): Promise<number> {
  const [circles, seen, me, labels] = await Promise.all([
    loadCircles(),
    loadSeenPayments(),
    loadWalletAddress(),
    loadLabels(),
  ])
  const seenSet = new Set(seen)
  const firstRun = seen.length === 0
  let fresh = 0
  for (const c of circles) {
    const payments = await fetchCirclePayments(c).catch(() => [])
    for (const p of payments) {
      const key = `${p.signature}:${p.payer}`
      if (seenSet.has(key)) continue
      seenSet.add(key)
      if (firstRun || p.payer === me) continue
      fresh++
      const who = labels[p.payer] ?? `${p.payer.slice(0, 4)}…${p.payer.slice(-4)}`
      const toMe = p.recipient === me
      await notifyNow(
        `${c.name}: ${who} paid`,
        toMe
          ? `${who} paid ${formatUsd(p.usdValue)} in ${p.token} for round ${p.round}.`
          : `Round ${p.round}: ${formatUsd(p.usdValue)} paid in ${p.token}.`,
        appUrl(`circle/${c.id}`),
      )
    }
  }
  await saveSeenPayments([...seenSet])
  return fresh
}

/** Automatic in-app payment checks run at most this often (Settings no longer has a manual button). */
export const PAYMENT_CHECK_GAP_MS = 60_000
let lastPaymentCheck: number | null = null
let paymentCheck: Promise<number> | null = null

/**
 * "Member paid" detection while Teza8 is open: called on app open, when it comes back to the front,
 * every few minutes while open and when the Circles tab is shown or refreshed. One run at a time
 * (so a payment is never announced twice) and at most once a minute unless `force`.
 */
export function checkPaymentsAuto(force = false): Promise<number> {
  if (paymentCheck) return paymentCheck
  const now = Date.now()
  if (!shouldRunCheck(lastPaymentCheck, now, PAYMENT_CHECK_GAP_MS, force)) return Promise.resolve(0)
  lastPaymentCheck = now
  paymentCheck = checkNewPayments()
    .catch(() => 0)
    .finally(() => {
      paymentCheck = null
    })
  return paymentCheck
}

export async function registerBackgroundTask() {
  const status = await BackgroundTask.getStatusAsync()
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) return false
  if (!(await TaskManager.isTaskRegisteredAsync(BACKGROUND_TASK))) {
    await BackgroundTask.registerTaskAsync(BACKGROUND_TASK, { minimumInterval: 30 })
  }
  return true
}
