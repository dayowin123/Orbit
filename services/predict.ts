import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { PublicKey } from '@solana/web3.js'
import { useCallback } from 'react'
import { useSettings } from '@/components/settings-provider'
import { buildJoinMemo, buildNewRoundMemo, newRoundId, PredAsset, PredRound, roundTimes, tipFor } from '@/lib/predict'
import { useTokenTransfer, TransferResult } from './pay'

export interface PredConfig {
  enabled: boolean
  escrow: string | null
  mint: string
  decimals: number
  minStakeUsdc: number
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { accept: 'application/json' } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((body as any)?.error || `Prediction service error ${res.status}`)
  return body as T
}

export function usePredConfig() {
  const { settings } = useSettings()
  const base = settings.proxyUrl.replace(/\/+$/, '')
  return useQuery({
    queryKey: ['pred-config', base],
    queryFn: () => getJson<PredConfig>(`${base}/pred/config`),
    staleTime: 3_600_000,
  })
}

export function usePredRounds(circleId: string | undefined, enabled: boolean) {
  const { settings } = useSettings()
  const base = settings.proxyUrl.replace(/\/+$/, '')
  return useQuery({
    queryKey: ['pred-rounds', base, circleId],
    queryFn: async () => (await getJson<{ rounds: PredRound[] }>(`${base}/pred/rounds?c=${circleId}`)).rounds,
    enabled: !!circleId && enabled,
    refetchInterval: 30_000,
    staleTime: 20_000,
  })
}

/** Stakes USDC into the escrow with the round memo (new round or join). One wallet signature. */
export function useStake() {
  const transfer = useTokenTransfer()
  const { connection } = useMobileWallet()
  const qc = useQueryClient()
  return useCallback(
    async (
      cfg: PredConfig,
      req:
        | { kind: 'new'; circleId: string; asset: PredAsset; durationS: number; guess: number; amountRaw: bigint }
        | { kind: 'join'; roundId: string; guess: number; amountRaw: bigint },
    ): Promise<TransferResult> => {
      if (!cfg.enabled || !cfg.escrow) throw new Error('Prediction rounds are not set up yet.')
      let memo: string
      if (req.kind === 'new') {
        const { lock, end } = roundTimes(Math.floor(Date.now() / 1000), req.durationS)
        memo = buildNewRoundMemo({
          id: newRoundId(),
          circleId: req.circleId,
          asset: req.asset,
          lock,
          end,
          guess: req.guess,
        })
      } else {
        memo = buildJoinMemo(req.roundId, req.guess)
      }
      const escrowLamports = BigInt(await connection.getBalance(new PublicKey(cfg.escrow)).catch(() => 0))
      const res = await transfer({
        recipient: cfg.escrow,
        mint: cfg.mint,
        decimals: cfg.decimals,
        amountRaw: req.amountRaw,
        memo,
        tipLamports: tipFor(escrowLamports),
      })
      qc.invalidateQueries({ queryKey: ['pred-rounds'] })
      return res
    },
    [transfer, connection, qc],
  )
}
