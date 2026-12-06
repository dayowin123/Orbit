import { findGenesisMints, isGenesisMint } from '@/lib/genesis'
import { SGT_GROUP, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@/lib/config'

function mint(group: string, pointer: string, owner = TOKEN_2022_PROGRAM_ID) {
  return {
    owner,
    data: {
      parsed: {
        type: 'mint',
        info: {
          extensions: [
            { extension: 'tokenGroupMember', state: { group, mint: 'x', memberNumber: 7 } },
            { extension: 'metadataPointer', state: { authority: 'auth', metadataAddress: pointer } },
          ],
        },
      },
    },
  }
}

describe('genesis check', () => {
  it('accepts a real SGT layout', () => {
    expect(isGenesisMint(mint(SGT_GROUP, SGT_GROUP))).toBe(true)
  })
  it('rejects spoofs', () => {
    expect(isGenesisMint(mint('FakeGroup', SGT_GROUP))).toBe(false)
    expect(isGenesisMint(mint(SGT_GROUP, 'Other'))).toBe(false)
    expect(isGenesisMint(mint(SGT_GROUP, SGT_GROUP, TOKEN_PROGRAM_ID))).toBe(false)
    expect(isGenesisMint({ owner: TOKEN_2022_PROGRAM_ID, data: {} })).toBe(false)
  })
  it('skips zero balances', () => {
    const accounts = { a: mint(SGT_GROUP, SGT_GROUP), b: mint(SGT_GROUP, SGT_GROUP), c: mint('x', 'x') }
    expect(
      findGenesisMints(
        [
          { mint: 'a', amountRaw: '1' },
          { mint: 'b', amountRaw: '0' },
          { mint: 'c', amountRaw: '1' },
          { mint: 'd', amountRaw: '1' },
        ],
        accounts,
      ),
    ).toEqual(['a'])
  })
})
