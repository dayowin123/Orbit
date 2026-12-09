/**
 * Which Solana cluster Orbit is on. Main (mainnet) is the default and the only one with real value;
 * Test (devnet) is a user setting for trying Orbit with free test SOL. No imports, so any module
 * (token registry, RPC, widget) can read it without an import cycle.
 */
export type NetworkId = 'mainnet' | 'devnet'
export const NETWORK_IDS: readonly NetworkId[] = ['mainnet', 'devnet']
export const DEFAULT_NETWORK: NetworkId = 'mainnet'

export function isNetworkId(v: unknown): v is NetworkId {
  return v === 'mainnet' || v === 'devnet'
}

/**
 * The network the app is on right now. Kept outside React so non-React code (RPC reads, the
 * widget, background checks) follows the setting. The settings provider and the settings loader
 * set it whenever settings are read or changed.
 */
let activeNetwork: NetworkId = DEFAULT_NETWORK
export const getActiveNetwork = (): NetworkId => activeNetwork
export function setActiveNetwork(n: unknown) {
  activeNetwork = isNetworkId(n) ? n : DEFAULT_NETWORK
}

/** Short label shown in the app. */
export const networkLabel = (n: NetworkId) => (n === 'devnet' ? 'Test' : 'Main')
