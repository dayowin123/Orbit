/**
 * Turns Mobile Wallet Adapter failures into messages a person can act on. Pure, so it is unit-tested.
 * Error codes come from @solana-mobile/mobile-wallet-adapter-protocol:
 *  - protocol errors (numbers): -1 authorization failed, -2 invalid payloads, -3 not signed (declined),
 *    -4 not submitted (signed but the wallet could not send), -5 too many payloads
 *  - session errors (strings): ERROR_WALLET_NOT_FOUND, ERROR_SESSION_TIMEOUT, ERROR_SESSION_CLOSED,
 *    ERROR_ASSOCIATION_CANCELLED, ...
 * Teza8 is mainnet-only. A wallet left in testnet/devnet mode (Phantom: Settings > Developer Settings >
 * Testnet Mode) can open and show nothing for a mainnet request, so the timeout text mentions it.
 */

import { friendlyError, isNetworkError } from './net-errors'

export const CONNECT_TIMEOUT_MS = 60_000
export const SIGN_TIMEOUT_MS = 120_000
/** After Teza8 comes back to the foreground with a wallet request still open, wait this long before calling it closed. */
export const RETURN_GRACE_MS = 15_000

export type WalletStage = 'connect' | 'sign'

export class WalletTimeoutError extends Error {
  constructor(public stage: WalletStage) {
    super(stage === 'connect' ? 'The wallet did not answer in time' : 'The wallet did not finish signing in time')
    this.name = 'WalletTimeoutError'
  }
}

/** The wallet app was closed (user came back to Teza8) without answering. */
export class WalletClosedError extends Error {
  constructor(public stage: WalletStage) {
    super('The wallet closed without answering')
    this.name = 'WalletClosedError'
  }
}

export function withTimeout<T>(p: Promise<T>, ms: number, stage: WalletStage): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const t = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new WalletTimeoutError(stage)), ms)
  })
  return Promise.race([p, t]).finally(() => clearTimeout(timer)) as Promise<T>
}

const codeOf = (e: unknown) => (e as { code?: unknown } | null)?.code
const rawOf = (e: unknown) => (e instanceof Error ? e.message : String(e ?? ''))

export const MAINNET_HINT =
  'Make sure your wallet is unlocked and on Solana mainnet (in Phantom, Testnet Mode must be off).'

/**
 * Android Power saving mode (Battery Saver) stops Phantom's approval sheet from appearing at all.
 * Shown first, before the force-stop advice, because it is the most common cause.
 */
export const POWER_SAVING_HINT = 'Approval not showing? Turn off Power saving mode, then try again.'

/** Phantom can hold a stuck session and never show the approval sheet; force stopping it clears that. */
export const FORCE_STOP_HINT =
  'If the approval never appears, Phantom may be stuck: open Settings > Apps > Phantom > Force stop, then tap Retry.'

/**
 * True when the saved authorization should be thrown away: the wallet rejected the auth token,
 * or the session broke in a way a stale token can cause. The next connect then starts clean.
 */
export function shouldResetAuthorization(e: unknown, stage: WalletStage = 'connect'): boolean {
  const code = codeOf(e)
  if (code === -1 || code === 'ERROR_AUTHORIZATION_FAILED') return true
  // A slow or closed wallet is not a bad token: never throw away a connection for that. Phantom can
  // take several seconds to hand the answer back after it returns to Teza8, and wiping the saved
  // authorization then is what made a fresh connect look like it "connected and dropped".
  if (e instanceof WalletTimeoutError || e instanceof WalletClosedError) return false
  return /authori[sz]ation (failed|invalid|revoked|expired)|auth[_ ]?token/i.test(rawOf(e))
}

/** True when the person simply said no in the wallet (no reset, no scary message). */
export function isUserCancel(e: unknown): boolean {
  const code = codeOf(e)
  return (
    code === -3 ||
    code === 'ERROR_ASSOCIATION_CANCELLED' ||
    code === 'ERROR_SESSION_CLOSED' ||
    /cancel|declin|reject|denied/i.test(rawOf(e))
  )
}

export function walletErrorTitle(e: unknown, stage: WalletStage = 'connect'): string {
  if (isUserCancel(e)) return stage === 'connect' ? 'Connection cancelled' : 'Payment cancelled'
  if (codeOf(e) === 'ERROR_WALLET_NOT_FOUND') return 'No wallet found'
  return stage === 'connect' ? 'Could not connect your wallet' : 'Payment not sent'
}

/** User-facing message for a connect or sign failure. */
export function walletErrorMessage(e: unknown, stage: WalletStage = 'connect'): string {
  const raw = rawOf(e)
  const code = codeOf(e)
  if (e instanceof WalletClosedError)
    return stage === 'connect'
      ? `The wallet closed without approving Teza8. ${POWER_SAVING_HINT} ${MAINNET_HINT} ${FORCE_STOP_HINT}`
      : 'Teza8 did not get an answer from the wallet. If you approved it, the payment may still arrive: check your wallet activity before paying again.'
  if (e instanceof WalletTimeoutError || code === 'ERROR_SESSION_TIMEOUT')
    return stage === 'connect'
      ? `The wallet opened but never approved the connection. ${POWER_SAVING_HINT} ${MAINNET_HINT} ${FORCE_STOP_HINT}`
      : `The wallet did not return a signature. If you approved it, check your wallet activity before paying again. ${POWER_SAVING_HINT} ${MAINNET_HINT}`
  if (code === 'ERROR_WALLET_NOT_FOUND' || /no installed wallet/i.test(raw))
    return 'No Solana wallet that supports Mobile Wallet Adapter is installed. Install Phantom, Solflare or the Solana Mobile Fake Wallet, then tap Retry.'
  if (code === -4)
    return 'The wallet signed but could not send the transaction. Keep a little SOL for network fees, then try again.'
  if (isUserCancel(e))
    return stage === 'connect'
      ? 'You cancelled the request in your wallet.'
      : 'You cancelled the payment in your wallet. Nothing was sent.'
  if (shouldResetAuthorization(e, stage))
    return 'Your wallet did not accept the saved connection, so Teza8 cleared it. Tap Retry to connect again.'
  if (isNetworkError(e)) return friendlyError(e)
  if (/cluster|chain mismatch|wrong network|network mismatch/i.test(raw)) return `Network mismatch. ${MAINNET_HINT}`
  return friendlyError(raw, 'Something went wrong with the wallet. Please try again.')
}
