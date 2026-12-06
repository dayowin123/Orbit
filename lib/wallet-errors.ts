/**
 * Turns Mobile Wallet Adapter failures into messages a person can act on. Pure, so it is unit-tested.
 * Facts behind the guidance (checked Dec 2026):
 * - Phantom only answers dapps on its own network. For devnet the user turns on
 *   Settings > Developer Settings > Testnet Mode and picks Solana Devnet
 *   (https://docs.phantom.com/developer-powertools/testnet-mode). On a mismatch Phantom can open
 *   and show nothing (https://solana.stackexchange.com/questions/4346).
 * - Android Battery Saver can block the local connection between the app and the wallet.
 */
import { NetworkId } from './config'

export const CONNECT_TIMEOUT_MS = 60_000
export const SIGN_TIMEOUT_MS = 120_000

export class WalletTimeoutError extends Error {
  constructor(public stage: 'connect' | 'sign') {
    super(stage === 'connect' ? 'The wallet did not answer in time' : 'The wallet did not finish signing in time')
    this.name = 'WalletTimeoutError'
  }
}

export function withTimeout<T>(p: Promise<T>, ms: number, stage: 'connect' | 'sign'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const t = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new WalletTimeoutError(stage)), ms)
  })
  return Promise.race([p, t]).finally(() => clearTimeout(timer)) as Promise<T>
}

export function networkGuidance(network: NetworkId): string {
  return network === 'devnet'
    ? 'Orbit is on Devnet. In Phantom turn on Settings > Developer Settings > Testnet Mode and choose Solana Devnet, or use Solflare or the Solana Mobile Fake Wallet set to Devnet. Or switch Orbit to Mainnet in Settings.'
    : 'Orbit is on Mainnet. If your wallet is in testnet or devnet mode, switch it back to Mainnet.'
}

/** User-facing message for a connect or sign failure. */
export function walletErrorMessage(e: unknown, network: NetworkId, stage: 'connect' | 'sign' = 'connect'): string {
  const raw = e instanceof Error ? e.message : String(e ?? '')
  const code = (e as { code?: unknown } | null)?.code
  if (e instanceof WalletTimeoutError || code === 'ERROR_SESSION_TIMEOUT')
    return `${stage === 'connect' ? 'The wallet opened but never approved the connection.' : 'The wallet did not return a signature.'} ${networkGuidance(network)} Also turn off Battery Saver, then try again.`
  if (code === 'ERROR_WALLET_NOT_FOUND' || /no installed wallet/i.test(raw))
    return 'No Solana wallet that supports Mobile Wallet Adapter is installed. Install Phantom, Solflare or the Solana Mobile Fake Wallet, then try again.'
  if (code === 'ERROR_ASSOCIATION_CANCELLED' || code === 'ERROR_SESSION_CLOSED' || /cancel|declin|reject/i.test(raw))
    return 'The request was cancelled in the wallet.'
  if (code === -1 || /authoriz/i.test(raw)) return `The wallet refused the connection. ${networkGuidance(network)}`
  if (/cluster|chain|network/i.test(raw)) return `Network mismatch. ${networkGuidance(network)}`
  return raw || 'Something went wrong with the wallet.'
}
