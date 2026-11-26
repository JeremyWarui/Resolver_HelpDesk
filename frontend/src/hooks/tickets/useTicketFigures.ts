import { AlertCircle, CheckCircle, FileText, Inbox, PauseCircle, Wrench } from 'lucide-react';
import { useAnalytics } from '@/hooks/useAnalytics';
import type { StatCardProps } from '@/components/shared/data/StatCard';
import type { Totals } from '@/types';

/**
 * The six figures above a ticket table, the same for every role; the JWT
 * scopes them. Five count the tickets raised in the window; Overdue counts
 * live work past target.
 */
export function useTicketFigures(): { cards: (StatCardProps & { id: string })[]; loading: boolean } {
  const { data, loading } = useAnalytics({ group_by: 'status' });
  const totals = (data?.totals ?? {}) as Partial<Totals>;
  const byStatus = new Map(data?.breakdown.map((row) => [String(row.key), row.total]) ?? []);
  const count = (...statuses: string[]) => statuses.reduce((sum, s) => sum + (byStatus.get(s) ?? 0), 0);
  const overdue = totals.overdue ?? 0;

  return {
    loading,
    cards: [
      { id: 'total', icon: FileText, tone: 'blue', label: 'Total Tickets', value: totals.total ?? 0, detail: 'Raised in this period' },
      { id: 'open', icon: Inbox, tone: 'blue', label: 'Open', value: count('open'), detail: 'Awaiting assignment' },
      { id: 'assigned', icon: Wrench, tone: 'amber', label: 'With a Technician', value: count('assigned', 'in_progress'), detail: 'Assigned or being worked on' },
      // Pending Work counts every hold; this card, only this period's tickets.
      { id: 'pending', icon: PauseCircle, tone: 'violet', label: 'On Hold', value: count('pending'), detail: "This period's tickets on hold" },
      { id: 'resolved', icon: CheckCircle, tone: 'green', label: 'Resolved', value: count('resolved', 'closed'), detail: 'Finished' },
      { id: 'overdue', icon: AlertCircle, tone: 'red', label: 'Overdue', value: overdue, detail: overdue > 0 ? 'Live and past target' : 'On track', alert: overdue > 0 },
    ],
  };
}
