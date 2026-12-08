import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { useCallback } from 'react'
import { SIGN_TIMEOUT_MS, shouldResetAuthorization, walletErrorMessage, withTimeout } from '@/lib/wallet-errors'
import { buildTransfer, waitForSignature } from './solana'
import { rejectOnReturn, resetWalletConnection } from './wallet'

export interface TransferRequest {
  recipient: string
  /** SPL mint, or null for native SOL. */
  mint: string | null
  decimals: number
  /** Exact base units (from a CoinGecko-priced quote, or a typed amount). */
  amountRaw: bigint
  memo?: string
  /** Extra SOL to the recipient (prediction escrow fees). */
  tipLamports?: bigint
}

export interface TransferResult {
  signature: string
  /** 'confirmed' on chain, or 'pending' when the wallet sent it but confirmation did not arrive in time. */
  status: 'confirmed' | 'pending'
}

/** A wallet failure already turned into a readable message (the screen shows it with Retry). */
export class WalletActionError extends Error {
  constructor(
    message: string,
    public cause?: unknown,
  ) {
    super(message)
    this.name = 'WalletActionError'
  }
}

/**
 * Builds the transfer, asks the wallet (Mobile Wallet Adapter) to sign and send it in one session
 * (authorize with the saved token, then sign_and_send_transactions with minContextSlot, which
 * Phantom requires), then polls the mainnet RPC for confirmation.
 * Works with Phantom, Solflare, Seed Vault and the Solana Mobile Fake Wallet.
 * The payer must already be connected: the confirm screen shows Connect first.
 */
export function useTokenTransfer() {
  const { account, connection, signAndSendTransactions, disconnect } = useMobileWallet()
  return useCallback(
    async (req: TransferRequest): Promise<TransferResult> => {
      if (!account) throw new WalletActionError('Connect your wallet first.')
      const payer = account.publicKey.toBase58()
      const { tx, minContextSlot, blockhash } = await buildTransfer(connection, { payer, ...req })
      let signature: string
      try {
        signature = await rejectOnReturn(
          withTimeout(signAndSendTransactions(tx, minContextSlot), SIGN_TIMEOUT_MS, 'sign'),
          'sign',
        )
      } catch (e) {
        if (shouldResetAuthorization(e, 'sign')) await resetWalletConnection(disconnect)
        throw new WalletActionError(walletErrorMessage(e, 'sign'), e)
      }
      const state = await waitForSignature(connection, signature, blockhash.lastValidBlockHeight)
      if (state === 'failed') throw new WalletActionError('The transaction failed on chain. Nothing was paid.')
      if (state === 'expired')
        throw new WalletActionError('The network did not include the transaction in time. Nothing was paid; try again.')
      return { signature, status: state === 'confirmed' ? 'confirmed' : 'pending' }
    },
    [account, connection, signAndSendTransactions, disconnect],
  )
}
