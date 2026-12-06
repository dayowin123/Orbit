import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { useCallback } from 'react'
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

/** Builds the transfer, asks the wallet (Mobile Wallet Adapter) to sign and send, then confirms. */
export function useTokenTransfer() {
  const { account, connect, connection, signAndSendTransaction } = useMobileWallet()
  return useCallback(
    async (req: TransferRequest): Promise<string> => {
      const payer = account?.publicKey.toBase58() ?? (await connect()).publicKey.toBase58()
      const { tx, minContextSlot, blockhash } = await buildTransfer(connection, { payer, ...req })
      const signature = await signAndSendTransaction(tx, minContextSlot)
      await connection.confirmTransaction({ signature, ...blockhash }, 'confirmed')
      return signature
    },
    [account, connect, connection, signAndSendTransaction],
  )
}
