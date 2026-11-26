/**
 * The email address is the identity — preview side.
 *
 * The rule lives in `backend/apps/accounts/identity.py` and the server is
 * authoritative; this only shows what it is about to derive, while the address
 * is still being typed, so nobody discovers the name their account was given
 * after the account exists. Change one, change the other.
 */

import type { Relation } from '@/constants/colors';
import type { Ticket } from '@/types';

interface DerivedIdentity {
  /** The email's local part — what the account's username will be. */
  username: string;
  /** How the person will be displayed: "jeremy.mwangi" → "Jeremy Mwangi". */
  name: string;
}

export function deriveIdentity(email: string): DerivedIdentity | null {
  if (!email.includes('@')) return null;
  const local = email.split('@')[0]?.trim().toLowerCase() ?? '';
  const parts = local.split('.').filter(Boolean);
  if (parts.length === 0) return null;
  return {
    username: local,
    name: parts.map(p => p.charAt(0).toUpperCase() + p.slice(1)).join(' '),
  };
}

/** Up to two initials from a full name, as an avatar shows them: "Jane Wanjiru Doe" → "JW". */
export function initials(name: string | null | undefined): string {
  const letters = (name ?? '').split(' ').map((part) => part[0]).filter(Boolean).slice(0, 2).join('');
  return letters.toUpperCase() || '?';
}

/** Who someone is to a job, for the colour of their initials. */
export function relation(person: { id: number } | null | undefined, ticket: Pick<Ticket, 'assigned_to' | 'raised_by'>, me: number | undefined): Relation {
  if (person?.id === me) return 'you';
  if (person?.id === ticket.assigned_to?.id) return 'technician';
  if (person?.id === ticket.raised_by?.id) return 'requester';
  return 'staff';
}
