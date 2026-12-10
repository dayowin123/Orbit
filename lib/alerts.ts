/**
 * Price alerts on any CoinGecko coin (by id) or any Solana token (by mint, GeckoTerminal
 * onchain price). Pure logic so it is unit-tested; checking and notifying live in services/alerts.ts.
 */
import { appUrl } from './deeplink'
export type AlertCondition = 'above' | 'below' | 'move'

export interface PriceAlert {
  id: string
  /** 'coin' = CoinGecko coin id; 'token' = Solana mint priced onchain. */
  kind: 'coin' | 'token'
  /** CoinGecko id (kind 'coin') or Solana mint address (kind 'token'). */
  ref: string
  symbol: string
  name: string
  condition: AlertCondition
  /** USD price for above/below; percent (e.g. 10 = ±10 %) for move. */
  value: number
  createdAt: number
  lastFiredAt?: number
  /** above/below alerts switch off after firing; move alerts re-arm after 24 h. */
  active: boolean
}

export interface PricePoint {
  priceUsd: number | null
  change24hPct: number | null
}

export const MOVE_COOLDOWN_MS = 24 * 3_600_000
export const MAX_ALERTS = 30

export function newAlertId(now = Date.now()): string {
  return `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export function validateAlertInput(condition: AlertCondition, value: number): string | null {
  if (!Number.isFinite(value) || value <= 0) return 'Enter a number above zero.'
  if (condition === 'move' && value > 1000) return 'Pick a move of 1000% or less.'
  return null
}

export function describeAlert(a: Pick<PriceAlert, 'symbol' | 'condition' | 'value'>): string {
  if (a.condition === 'move') return `${a.symbol} moves ${a.value}% in 24h`
  return `${a.symbol} ${a.condition === 'above' ? 'goes above' : 'drops below'} ${fmt(a.value)}`
}

function fmt(n: number): string {
  if (n >= 1) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  return `$${Number(n.toPrecision(4))}`
}

/** Decides whether an alert fires for the latest CoinGecko price. */
export function evaluateAlert(
  a: PriceAlert,
  p: PricePoint | undefined,
  now = Date.now(),
): { fire: boolean; title?: string; body?: string } {
  if (!a.active || !p) return { fire: false }
  if (a.condition === 'move') {
    if (p.change24hPct === null || !Number.isFinite(p.change24hPct)) return { fire: false }
    if (a.lastFiredAt && now - a.lastFiredAt < MOVE_COOLDOWN_MS) return { fire: false }
    if (Math.abs(p.change24hPct) < a.value) return { fire: false }
    const dir = p.change24hPct >= 0 ? 'up' : 'down'
    return {
      fire: true,
      title: `${a.symbol} is ${dir} ${Math.abs(p.change24hPct).toFixed(1)}% in 24h`,
      body: `${a.name}${p.priceUsd !== null ? ` is now ${fmt(p.priceUsd)}` : ''}. Price data by CoinGecko.`,
    }
  }
  if (p.priceUsd === null || !Number.isFinite(p.priceUsd)) return { fire: false }
  const hit = a.condition === 'above' ? p.priceUsd >= a.value : p.priceUsd <= a.value
  if (!hit) return { fire: false }
  return {
    fire: true,
    title: `${a.symbol} ${a.condition === 'above' ? 'is above' : 'is below'} ${fmt(a.value)}`,
    body: `${a.name} is now ${fmt(p.priceUsd)}. Price data by CoinGecko.`,
  }
}

/** The alert after it fired: price alerts switch off, move alerts remember when. */
export function afterFire(a: PriceAlert, now = Date.now()): PriceAlert {
  return a.condition === 'move' ? { ...a, lastFiredAt: now } : { ...a, lastFiredAt: now, active: false }
}

/** Ids/mints to fetch: one /simple/price call for coins, one onchain token_price call for mints. */
export function alertTargets(alerts: PriceAlert[]): { coinIds: string[]; mints: string[] } {
  const live = alerts.filter((a) => a.active)
  return {
    coinIds: [...new Set(live.filter((a) => a.kind === 'coin').map((a) => a.ref))].slice(0, 50),
    mints: [...new Set(live.filter((a) => a.kind === 'token').map((a) => a.ref))].slice(0, 30),
  }
}

/** Deep link a notification opens. */
export function alertUrl(a: Pick<PriceAlert, 'kind' | 'ref'>): string {
  return a.kind === 'coin' ? appUrl(`coin/${a.ref}`) : appUrl(`token/${a.ref}`)
}
