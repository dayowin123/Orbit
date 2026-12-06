import * as Contacts from 'expo-contacts/legacy'
import { isValidAddress } from '@/lib/address'

/**
 * Contacts are used only for names. Device contacts never leave the phone.
 * A contact can also carry a Solana address in its note field (e.g. "sol: 9hSR…"),
 * which lets voice commands like "send 5 USDC to Sam" resolve without setup.
 */
export interface AddressBookEntry {
  name: string
  address: string
  source: 'label' | 'contact'
}

const ADDRESS_RE = /[1-9A-HJ-NP-Za-km-z]{32,44}/g

export function addressesInText(text: string | undefined | null): string[] {
  if (!text) return []
  return (text.match(ADDRESS_RE) ?? []).filter(isValidAddress)
}

export async function pickContactName(): Promise<{ name: string; address: string | null } | null> {
  const perm = await Contacts.requestPermissionsAsync()
  if (!perm.granted) throw new Error('Contacts permission was not granted')
  const c = await Contacts.presentContactPickerAsync()
  if (!c) return null
  const full = c.id
    ? await Contacts.getContactByIdAsync(c.id, [Contacts.Fields.Name, Contacts.Fields.Note]).catch(() => c)
    : c
  return { name: full?.name ?? c.name ?? 'Contact', address: addressesInText(full?.note)[0] ?? null }
}

/** Saved labels plus device contacts whose note holds a Solana address. */
export async function loadAddressBook(labels: Record<string, string>): Promise<AddressBookEntry[]> {
  const entries: AddressBookEntry[] = Object.entries(labels).map(([address, name]) => ({
    name,
    address,
    source: 'label',
  }))
  try {
    const perm = await Contacts.getPermissionsAsync()
    if (perm.granted) {
      const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.Name, Contacts.Fields.Note] })
      for (const c of data) {
        const addr = addressesInText(c.note)[0]
        if (addr && c.name && !labels[addr]) entries.push({ name: c.name, address: addr, source: 'contact' })
      }
    }
  } catch {}
  return entries
}
