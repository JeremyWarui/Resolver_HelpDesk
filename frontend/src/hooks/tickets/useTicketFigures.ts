import { AlertCircle, Check, CheckCircle, Clock, FileText, Inbox, PauseCircle, Wrench } from 'lucide-react';
import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { useAnalytics } from '@/hooks/useAnalytics';
import { getTickets } from '@/lib/api/tickets';
import { age } from '@/utils/date';
import type { StatCardProps } from '@/components/shared/data/StatCard';
import type { Page } from '@/lib/api/client';
import type { Ticket, TicketsParams, Totals } from '@/types';

type Card = StatCardProps & { id: string };

/** The live queues the supervisor cards count, each read in full up to the page cap. */
const QUEUES: Record<'open' | 'working' | 'held' | 'overdue', Partial<TicketsParams>> = {
  open: { status: 'open', ordering: 'created_at' },
  working: { status: 'in_progress' },
  held: { status: 'pending' },
  overdue: { overdue: '1' },
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const WEEK_MS = 7 * 86_400_000;

/**
 * The figures above a ticket table. The JWT scopes every one of them.
 *
 * `supervisor`: what is waiting, being worked, held and late now, and how much
 * finished on time this week. `requester`: the account's own tickets in the window.
 */
export function useTicketFigures(kind: 'supervisor' | 'requester'): { cards: Card[]; loading: boolean } {
  const supervisor = kind === 'supervisor';
  const [now] = useState(Date.now);
  const queues = useQueries({
    queries: Object.entries(QUEUES).map(([key, params]) => ({
      queryKey: ['tickets', 'figures', key],
      queryFn: () => getTickets({ ...params, page_size: 100 }),
      enabled: supervisor,
    })),
  }) as { data?: Page<Ticket>; isLoading: boolean }[];
  const week = useAnalytics({ days: 7 }, { enabled: supervisor });
  const window = useAnalytics({ group_by: 'status', mine: 1 }, { enabled: !supervisor });

  if (supervisor) {
    const [open, working, held, overdue] = queues.map((q) => q.data);
    const rows = (p?: Page<Ticket>) => p?.results ?? [];
    const cards = new Set(rows(open).map((t) => t.job_card_no).filter(Boolean)).size;
    const oldest = rows(open)[0];
    const technicians = new Set(rows(working).map((t) => t.assigned_to?.id).filter(Boolean)).size;
    const stalled = rows(held).filter((t) => t.paused_at && now - new Date(t.paused_at).getTime() >= WEEK_MS).length;
    const atHod = rows(overdue).filter((t) => t.current_level === 'hod').length;
    const pct = (week.data?.totals as Partial<Totals> | undefined)?.resolution_sla_pct;
    return {
      loading: queues.some((q) => q.isLoading) || week.loading,
      cards: [
        { id: 'open', icon: Inbox, tone: 'blue', label: 'Unassigned', value: open?.count ?? 0,
          detail: oldest ? `${plural(cards, 'job card')} · oldest ${age(oldest.created_at)}` : 'Nothing waiting' },
        { id: 'working', icon: Wrench, tone: 'amber', label: 'In progress', value: working?.count ?? 0,
          detail: `across ${plural(technicians, 'technician')}` },
        { id: 'held', icon: PauseCircle, tone: 'violet', label: 'On hold', value: held?.count ?? 0,
          detail: `${stalled} held over a week` },
        { id: 'overdue', icon: Clock, tone: 'red', label: 'Overdue', value: overdue?.count ?? 0,
          detail: `with the HOD: ${atHod}`, alert: (overdue?.count ?? 0) > 0 },
        { id: 'on-time', icon: Check, tone: 'green', label: 'Resolved on time', value: pct == null ? '—' : `${pct}%`,
          detail: 'last 7 days' },
      ],
    };
  }

  const totals = (window.data?.totals ?? {}) as Partial<Totals>;
  const byStatus = new Map(window.data?.breakdown.map((row) => [String(row.key), row.total]) ?? []);
  const count = (...statuses: string[]) => statuses.reduce((sum, s) => sum + (byStatus.get(s) ?? 0), 0);
  const late = totals.overdue ?? 0;
  return {
    loading: window.loading,
    cards: [
      { id: 'total', icon: FileText, tone: 'blue', label: 'Total Tickets', value: totals.total ?? 0, detail: 'Raised in this period' },
      { id: 'open', icon: Inbox, tone: 'blue', label: 'Open', value: count('open'), detail: 'Awaiting assignment' },
      { id: 'assigned', icon: Wrench, tone: 'amber', label: 'With a Technician', value: count('assigned', 'in_progress'), detail: 'Assigned or being worked on' },
      { id: 'pending', icon: PauseCircle, tone: 'violet', label: 'On Hold', value: count('pending'), detail: "This period's tickets on hold" },
      { id: 'resolved', icon: CheckCircle, tone: 'green', label: 'Resolved', value: count('resolved', 'closed'), detail: 'Finished' },
      { id: 'overdue', icon: AlertCircle, tone: 'red', label: 'Overdue', value: late, detail: late > 0 ? 'Live and past target' : 'On track', alert: late > 0 },
    ],
  };
}
