import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { PublicKey } from '@solana/web3.js'
import { useCallback } from 'react'
import { useSettings } from '@/components/settings-provider'
import {
  buildJoinMemo,
  buildNewRoundMemo,
  entryOpen,
  newRoundId,
  PRED_COINS,
  PredAsset,
  PredCoin,
  PredRound,
  roundTimes,
  tipFor,
} from '@/lib/predict'
import { useTokenTransfer, TransferResult } from './pay'

export interface PredConfig {
  enabled: boolean
  escrow: string | null
  mint: string
  decimals: number
  minStakeUsdc: number
  /** Servers with SOL stakes list both coins; older ones only USDC. */
  coins?: Partial<Record<PredCoin, { mint: string | null; decimals: number; minStake: number }>>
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

/** Coins this server accepts (SOL first when it supports it). */
export const coinsOf = (cfg: PredConfig | undefined): PredCoin[] => (cfg?.coins?.sol ? ['sol', 'usdc'] : ['usdc'])

/**
 * Stakes SOL or USDC into the escrow with the round memo (new round or join), via Phantom (one
 * approval). A join first asks the server whether entries are still open, so a stake is never
 * sent after the cutoff.
 */
export function useStake() {
  const transfer = useTokenTransfer()
  const { connection } = useMobileWallet()
  const qc = useQueryClient()
  return useCallback(
    async (
      cfg: PredConfig,
      req:
        | {
            kind: 'new'
            circleId: string
            asset: PredAsset
            durationS: number
            guess: number
            amountRaw: bigint
            coin: PredCoin
          }
        | { kind: 'join'; roundId: string; guess: number; amountRaw: bigint; coin: PredCoin; lock: number },
      base?: string,
    ): Promise<TransferResult> => {
      if (!cfg.enabled || !cfg.escrow) throw new Error('Prediction rounds are not set up yet.')
      const coin = PRED_COINS[req.coin]
      let memo: string
      if (req.kind === 'join') {
        if (!entryOpen(req.lock, Math.floor(Date.now() / 1000))) throw new Error('Entries for this round are closed.')
        if (base) {
          const res = await fetch(`${base}/pred/round?id=${encodeURIComponent(req.roundId)}`).catch(() => null)
          if (res && res.status === 409) throw new Error('Entries for this round are closed.')
        }
      }
      if (req.kind === 'new') {
        const { lock, end } = roundTimes(Math.floor(Date.now() / 1000), req.durationS)
        memo = buildNewRoundMemo({
          id: newRoundId(),
          circleId: req.circleId,
          asset: req.asset,
          lock,
          end,
          guess: req.guess,
          coin: req.coin,
        })
      } else {
        memo = buildJoinMemo(req.roundId, req.guess)
      }
      const escrowLamports = BigInt(await connection.getBalance(new PublicKey(cfg.escrow)).catch(() => 0))
      const res = await transfer({
        recipient: cfg.escrow,
        mint: coin.mint,
        decimals: coin.decimals,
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
