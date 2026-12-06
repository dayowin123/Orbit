import { Circle } from '@/lib/circle/types'

// Deterministic keys (Keypair.fromSeed(fill(1..4))) so tests are stable.
export const keys = [
  'AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9',
  '9hSR6S7WPtxmTojgo6GG3k4yDPecgJY292j7xrsUGWBu',
  'GyGKxMyg1p9SsHfm15MkNUu1u9TN2JtTspcdmrtGUdse',
  'EdmxWPmx2WH6WgFfTdu9xfkYf3k1g5wD1zccTVySEEh1',
]

export function makeCircle(over: Partial<Circle> = {}): Circle {
  return {
    id: 'abc123xyz0',
    name: 'Family Circle',
    amountUsd: 10,
    cadence: 'weekly',
    startDate: '2026-12-07',
    members: keys,
    network: 'mainnet',
    ...over,
  }
}

/** Fake associated-token-account derivation: one account per (owner, mint). */
export const ata = (owner: string, mint: string) => `ata_${owner}_${mint.slice(0, 4)}`
