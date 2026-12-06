import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { useCallback } from 'react'
import { useSettings } from '@/components/settings-provider'
import {
  CONNECT_TIMEOUT_MS,
  SIGN_TIMEOUT_MS,
  WalletTimeoutError,
  walletErrorMessage,
  withTimeout,
} from '@/lib/wallet-errors'
import { buildTransfer } from './solana'

export interface TransferRequest {
  recipient: string
  /** SPL mint, or null for native SOL. */
  mint: string | null
  decimals: number
  /** Exact base units (from a CoinGecko-priced quote, or a typed amount). */
  amountRaw: bigint
  memo?: string
}

/**
 * Builds the transfer, asks the wallet (Mobile Wallet Adapter) to sign and send, then confirms.
 * minContextSlot is always passed: Phantom requires it for sign_and_send_transactions.
 * Works with Phantom, Solflare, Seed Vault and the Solana Mobile Fake Wallet.
 */
export function useTokenTransfer() {
  const { account, connect, connection, signAndSendTransactions } = useMobileWallet()
  const { settings } = useSettings()
  return useCallback(
    async (req: TransferRequest): Promise<string> => {
      const wallet = (stage: 'connect' | 'sign') => (e: unknown) => {
        if (e instanceof WalletTimeoutError || (e as { code?: unknown })?.code)
          throw new Error(walletErrorMessage(e, settings.network, stage))
        throw e
      }
      const payer =
        account?.publicKey.toBase58() ??
        (await withTimeout(connect(), CONNECT_TIMEOUT_MS, 'connect').catch(wallet('connect'))).publicKey.toBase58()
      const { tx, minContextSlot, blockhash } = await buildTransfer(connection, { payer, ...req })
      const signature = await withTimeout(signAndSendTransactions(tx, minContextSlot), SIGN_TIMEOUT_MS, 'sign').catch(
        wallet('sign'),
      )
      await connection.confirmTransaction({ signature, ...blockhash }, 'confirmed')
      return signature
    },
    [account, connect, connection, signAndSendTransactions, settings.network],
  )
}
