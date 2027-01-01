import { useState } from 'react';
import { toast } from 'sonner';
import { setPriority } from '@/lib/api/tickets';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { drfMessages } from '@/utils/handleDRFError';
import { plural } from '@/utils/format';
import type { Priority, Ticket } from '@/types';

/** Gives one or more tickets a priority, then says what became of them. */
export function useSetPriority() {
  const invalidate = useTicketInvalidate();
  const [busy, setBusy] = useState(false);

  async function set(tickets: Ticket[], priority: Pick<Priority, 'id' | 'name'>) {
    const refused: string[] = [];
    setBusy(true);
    for (const t of tickets) {
      try {
        await setPriority(t.id, priority.id);
      } catch (error) {
        refused.push(`${t.ticket_no}: ${drfMessages(error).join(' ') || 'the server refused it.'}`);
      }
    }
    invalidate();
    setBusy(false);
    const done = tickets.length - refused.length;
    if (done) toast.success(`${tickets.length === 1 ? tickets[0].ticket_no : plural(done, 'ticket')} set to ${priority.name}.`);
    if (refused.length) toast.error(refused.join(' '));
  }

  return { set, busy };
}
