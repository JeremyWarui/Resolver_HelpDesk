import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useTechnicians } from '@/hooks/useTechnicians';
import { usePriorities } from '@/hooks/usePriorities';
import { useBulkAssign } from '@/hooks/tickets/useBulkAssign';
import { getTickets } from '@/lib/api/tickets';
import { useUIStore } from '@/stores/uiStore';
import { floatingBarClass } from '@/components/shared/data/floatingBar';
import { cn } from '@/lib/utils';
import type { BulkResult, Ticket } from '@/types';

const KEEP = 'keep';

/**
 * The one place to act on many jobs: assign the ticked jobs to a technician,
 * at one priority or each its own, with a handover note.
 *
 * Only technicians who cover every ticked job's trade at its campus are offered.
 */
export function BulkBar({ jobs, onClear, onResult }: {
  jobs: Ticket[];
  onClear: () => void;
  onResult: (result: BulkResult) => void;
}) {
  const sidebarOpen = useUIStore((s) => s.sidebarOpen);
  const campuses = [...new Set(jobs.map((t) => t.requester_campus?.id).filter((id): id is number => id != null))];
  const trades = [...new Set(jobs.map((t) => t.trade?.id).filter((id): id is number => id != null))];
  const { technicians } = useTechnicians({ campus: campuses.length === 1 ? campuses[0] : null, trade: trades.length === 1 ? trades[0] : null });
  const fit = technicians.filter((t) => trades.every((id) => t.trade_ids.includes(id)) && campuses.every((id) => t.campus_ids.includes(id)));
  const loads = useQueries({
    queries: fit.map((t) => ({
      queryKey: ['tickets', 'count', { assigned_to: t.id, status: 'active' }],
      queryFn: () => getTickets({ assigned_to: t.id, status: 'active', page_size: 1 }).then((r) => r.count),
    })),
  });
  const { priorities } = usePriorities();
  const { assign, busy } = useBulkAssign();

  const [techId, setTechId] = useState('');
  const [priority, setPriority] = useState(KEEP);
  const [note, setNote] = useState('');
  const tech = fit.find((t) => String(t.id) === techId);
  const n = jobs.length;

  const submit = async () => {
    if (!tech) return;
    onResult(await assign({
      jobs,
      assignee: { id: tech.id, full_name: tech.full_name },
      priorityId: priority === KEEP ? undefined : Number(priority),
      note,
    }));
  };

  const control = 'h-9 border-dark-line bg-dark-raised text-white';
  const picker = cn(control, 'w-auto gap-1.5 px-3 font-semibold [&_svg]:size-3.5');
  return (
    <div role="toolbar" aria-label="Bulk actions" className={cn(floatingBarClass(sidebarOpen), 'flex items-center gap-2.5 whitespace-nowrap py-2 pl-4 pr-2')}>
      <span className="font-semibold">{n} selected</span>
      <span aria-hidden className="h-5 w-px bg-dark-line" />
      <span className="text-dark-muted">Assign to</span>
      <Select value={techId} onValueChange={setTechId}>
        <SelectTrigger aria-label="Assign to" className={picker} disabled={fit.length === 0}>
          <SelectValue placeholder={fit.length ? 'Pick a technician' : 'Nobody covers every job picked'} />
        </SelectTrigger>
        <SelectContent>
          {fit.map((t, i) => (
            <SelectItem key={t.id} value={String(t.id)}>
              {t.full_name}{loads[i]?.data != null ? ` · ${loads[i].data} active` : ''}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="text-dark-muted">Priority</span>
      <Select value={priority} onValueChange={setPriority}>
        <SelectTrigger aria-label="Priority" className={picker}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={KEEP}>Keep each</SelectItem>
          {[...priorities].sort((a, b) => b.rank - a.rank).map((p) => (
            <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        aria-label="Handover note"
        placeholder="Handover note (optional)"
        className={cn(control, 'w-57.5 rounded-lg border px-2.5 text-ui outline-none placeholder:text-dark-muted focus:border-dark-muted')}
      />
      <Button onClick={submit} disabled={!tech || busy}>{busy ? 'Assigning…' : `Assign ${n} job${n === 1 ? '' : 's'}`}</Button>
      <Button variant="ghost" size="icon" onClick={onClear} aria-label="Clear selection" className="size-8 text-dark-muted hover:bg-dark-raised hover:text-white">
        <X />
      </Button>
    </div>
  );
}
