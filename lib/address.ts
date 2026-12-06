/** Dependency-free Solana address checks (base58, 32 bytes). */
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

export function base58Decode(s: string): Uint8Array | null {
  let n = 0n
  for (const ch of s) {
    const v = B58.indexOf(ch)
    if (v === -1) return null
    n = n * 58n + BigInt(v)
  }
  const bytes: number[] = []
  while (n > 0n) {
    bytes.unshift(Number(n & 0xffn))
    n >>= 8n
  }
  for (const ch of s) {
    if (ch !== '1') break
    bytes.unshift(0)
  }
  return Uint8Array.from(bytes)
}

export function isValidAddress(value: string): boolean {
  if (typeof value !== 'string' || value.length < 32 || value.length > 44) return false
  const b = base58Decode(value)
  return !!b && b.length === 32
}

export function shortAddress(value: string, n = 4): string {
  if (!value || value.length <= n * 2 + 1) return value
  return `${value.slice(0, n)}…${value.slice(-n)}`
}
