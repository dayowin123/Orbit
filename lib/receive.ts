/**
 * Receive sheet copy (pure, unit-tested). On Solana one wallet address receives SOL, USDC and
 * every SPL token (the wallet creates the token account), so Teza8 shows one address for all.
 */
export type ReceiveKind = 'SOL' | 'USDC' | 'ANY'

/** The line under the address for the selected chip. */
export const RECEIVE_HINT: Record<ReceiveKind, string> = {
  SOL: 'Send SOL on Solana to this address',
  USDC: 'Send USDC on Solana to this address',
  ANY: 'Any token on Solana can come here',
}

/** Always shown: the same address works for every Solana token. */
export const SAME_ADDRESS_NOTE = 'Same address for SOL, USDC and any Solana token'

/** Always shown (amber pill) and included in the Share text. */
export const NETWORK_WARNING = 'Solana network only. Tokens sent on Ethereum, BSC or other networks will be lost.'

/** What Share sends: the address on its own line (easy to copy), then the network warning. */
export function receiveShareMessage(address: string): string {
  return `My Solana wallet address (SOL, USDC and any Solana token):\n${address}\n\n${NETWORK_WARNING}`
}
