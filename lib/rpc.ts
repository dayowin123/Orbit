/**
 * fetch wrapper for @solana/web3.js Connection: tries the primary mainnet RPC, and on a rate limit
 * (429), a block (403), a server error (5xx) or a network failure retries on the fallback RPC, with a
 * short backoff between rounds. Pure apart from the injected fetch/sleep, so it is unit-tested.
 */
type FetchLike = (input: string, init?: any) => Promise<{ status: number; ok: boolean }>

export const RETRYABLE = (status: number) => status === 429 || status === 403 || status >= 500

export function makeRpcFetch<F extends FetchLike>(
  urls: string[],
  fetchImpl: F,
  opts: { rounds?: number; backoffMs?: number; sleep?: (ms: number) => Promise<void> } = {},
) {
  const endpoints = [...new Set(urls.filter(Boolean))]
  const rounds = opts.rounds ?? 2
  const backoff = opts.backoffMs ?? 600
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  return async function rpcFetch(_input: unknown, init?: unknown): Promise<Awaited<ReturnType<F>>> {
    let lastRes: Awaited<ReturnType<F>> | undefined
    let lastErr: unknown
    for (let round = 0; round < rounds; round++) {
      if (round > 0) await sleep(backoff * round)
      for (const url of endpoints) {
        try {
          const res = (await fetchImpl(url, init)) as Awaited<ReturnType<F>>
          if (!RETRYABLE(res.status)) return res
          lastRes = res
        } catch (e) {
          lastErr = e
        }
      }
    }
    if (lastRes) return lastRes
    throw lastErr instanceof Error ? lastErr : new Error('Solana RPC unreachable')
  }
}
