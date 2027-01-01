import { useState, useSyncExternalStore } from 'react';
import { isBlank, newRow, type RequestRow } from '@/components/shared/request/draft';
import { useAuthStore } from '@/stores/authStore';
import { formatPhoneLocal } from '@/utils/phone';

interface Kept {
  rows: RequestRow[];
  /** The number to ring as typed here; null while it is the one on the profile. */
  contact: string | null;
}

/** What is being written, per account and card, kept while the person looks at another page. Reloading the app drops it. */
const kept = new Map<string, Kept>();
const readers = new Set<() => void>();
const subscribe = (reader: () => void) => {
  readers.add(reader);
  return () => { readers.delete(reader); };
};
const put = (id: string, draft: Kept) => {
  kept.set(id, draft);
  readers.forEach((read) => read());
};

/** What a page opens on: the draft kept, with a row for `tradeCode` when it asks for one. */
function opening(was: Kept = { rows: [], contact: null }, tradeCode = ''): Kept {
  if (was.rows.length && !tradeCode) return was;
  const last = was.rows[was.rows.length - 1] as RequestRow | undefined;
  const row = newRow({ ...(last && { facilityId: last.facilityId, where: last.where }), tradeCode });
  return { ...was, rows: [...(last && isBlank(last) ? was.rows.slice(0, -1) : was.rows), row] };
}

/** The rows being written and the number to ring. `tradeCode` is the section a new row opens on. */
export function useRequestDraft(cardNo?: string, tradeCode?: string) {
  const user = useAuthStore((s) => s.user);
  const id = `${user?.id}/${cardNo ?? ''}`;
  useState(() => { kept.set(id, opening(kept.get(id), tradeCode)); });
  const draft = useSyncExternalStore(subscribe, () => kept.get(id)!);

  return {
    rows: draft.rows,
    contact: draft.contact ?? formatPhoneLocal(user?.phone),
    setRows: (next: RequestRow[] | ((was: RequestRow[]) => RequestRow[])) => {
      const was = kept.get(id)!;
      put(id, { ...was, rows: typeof next === 'function' ? next(was.rows) : next });
    },
    setContact: (contact: string) => put(id, { ...kept.get(id)!, contact }),
    /** Takes everything off the page; what it gives back puts it there again. */
    take: () => {
      put(id, opening());
      return () => put(id, draft);
    },
  };
}
