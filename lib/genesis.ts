import { SGT_GROUP, TOKEN_2022_PROGRAM_ID } from './config'

/**
 * Seeker Genesis Token check (display only - entitlement decisions belong on a server).
 * A mint is an SGT when it is owned by Token-2022 and BOTH its TokenGroupMember.group
 * and its MetadataPointer.metadataAddress equal the SGT group mint.
 * https://docs.solanamobile.com/solana-mobile-stack/seeker-genesis-token
 */
export interface ParsedMintExtension {
  extension: string
  state?: Record<string, unknown>
}

export function isGenesisMint(mintAccount: {
  owner: string
  data: { parsed?: { type?: string; info?: { extensions?: ParsedMintExtension[] } } }
}): boolean {
  if (mintAccount.owner !== TOKEN_2022_PROGRAM_ID) return false
  const parsed = mintAccount.data?.parsed
  if (!parsed || parsed.type !== 'mint') return false
  const ext = parsed.info?.extensions ?? []
  const member = ext.find((e) => e.extension === 'tokenGroupMember')
  const pointer = ext.find((e) => e.extension === 'metadataPointer')
  return member?.state?.group === SGT_GROUP && pointer?.state?.metadataAddress === SGT_GROUP
}

export interface HeldToken {
  mint: string
  amountRaw: string
}

/** Returns SGT mints held with a non-zero balance. */
export function findGenesisMints(
  held: HeldToken[],
  mintAccounts: Record<string, Parameters<typeof isGenesisMint>[0] | null>,
): string[] {
  return held
    .filter((t) => t.amountRaw !== '0' && BigInt(t.amountRaw) > 0n)
    .filter((t) => {
      const acc = mintAccounts[t.mint]
      return !!acc && isGenesisMint(acc)
    })
    .map((t) => t.mint)
}
