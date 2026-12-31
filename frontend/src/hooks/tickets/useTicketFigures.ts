import { Check, Clock, PauseCircle, UserPlus, Wrench } from 'lucide-react';
import { plural, tooFew } from '@/utils/format';
import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { useAnalytics } from '@/hooks/useAnalytics';
import { getTickets } from '@/lib/api/tickets';
import { ago } from '@/utils/date';
import type { StatCardItem } from '@/components/shared/data/StatCard';
import type { Page } from '@/lib/api/client';
import type { Ticket, TicketsParams } from '@/types';

/** The live queues the supervisor cards count, each read in full up to the page cap. */
const QUEUES: Record<'open' | 'working' | 'held' | 'overdue', Partial<TicketsParams>> = {
  open: { status: 'open', ordering: 'created_at' },
  working: { status: 'in_progress' },
  held: { status: 'pending' },
  overdue: { overdue: '1' },
};

const WEEK_MS = 7 * 86_400_000;

/**
 * The figures above a ticket table: what is waiting, being worked, held and
 * late now, and how much finished on time in the last seven days. The JWT scopes each.
 */
export function useTicketFigures(): { cards: StatCardItem[]; loading: boolean } {
  const [now] = useState(Date.now);
  const queues = useQueries({
    queries: Object.entries(QUEUES).map(([key, params]) => ({
      queryKey: ['tickets', 'figures', key],
      queryFn: () => getTickets({ ...params, page_size: 100 }),
    })),
  }) as { data?: Page<Ticket>; isLoading: boolean }[];
  const week = useAnalytics({ days: 7 });

  const [open, working, held, overdue] = queues.map((q) => q.data);
  const rows = (p?: Page<Ticket>) => p?.results ?? [];
  const cards = new Set(rows(open).map((t) => t.job_card_no).filter(Boolean)).size;
  const oldest = rows(open)[0];
  const technicians = new Set(rows(working).map((t) => t.assigned_to?.id).filter(Boolean)).size;
  const stalled = rows(held).filter((t) => t.paused_at && now - new Date(t.paused_at).getTime() >= WEEK_MS).length;
  const atHod = rows(overdue).filter((t) => t.current_level === 'hod').length;
  const totals = week.data?.totals;
  const pct = totals?.resolution_sla_pct;
  // A queue that did not load has no count, which is not the same as none.
  const count = (page: Page<Ticket> | undefined, detail: string) =>
    page ? { value: page.count ?? 0, detail } : { value: '—', detail: 'Could not load' };
  return {
    loading: queues.some((q) => q.isLoading) || week.loading,
    cards: [
      { id: 'open', icon: UserPlus, tone: 'blue', label: 'Unassigned',
        ...count(open, oldest ? `${plural(cards, 'job card')} · oldest ${ago(oldest.created_at)}` : 'None right now') },
      { id: 'working', icon: Wrench, tone: 'amber', label: 'In progress',
        ...count(working, `across ${plural(technicians, 'technician')}`) },
      { id: 'held', icon: PauseCircle, tone: 'violet', label: 'On hold',
        ...count(held, `${stalled} held over a week`) },
      { id: 'overdue', icon: Clock, tone: 'red', label: 'Overdue',
        ...count(overdue, `${atHod} with the HOD`), alert: (overdue?.count ?? 0) > 0 },
      { id: 'on-time', icon: Check, tone: 'green', label: 'Resolved on time', value: pct == null ? '—' : `${pct}%`,
        detail: tooFew(totals?.settled, 'job') ?? 'last 7 days' },
    ],
  };
}
