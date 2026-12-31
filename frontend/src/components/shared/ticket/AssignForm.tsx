// Who takes some jobs, at what priority, and what they are told: along the bulk
// bar for the ticked jobs, or stacked in a popover for the one in the panel.

import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FIELD } from '@/components/shared/forms/field';
import { useBulkAssign } from '@/hooks/tickets/useBulkAssign';
import { usePriorities } from '@/hooks/usePriorities';
import { useFitTechnicians } from '@/hooks/useTechnicians';
import { cn } from '@/lib/utils';
import type { BulkResult, Ticket } from '@/types';
import { plural } from '@/utils/format';

const KEEP = 'keep';

/** Offers only technicians who cover every job. */
export function AssignForm({ jobs, stacked = false, onResult }: {
  jobs: Ticket[];
  stacked?: boolean;
  onResult: (result: BulkResult) => void;
}) {
  const { fit, loading } = useFitTechnicians(jobs);
  const { priorities } = usePriorities();
  const { assign, busy } = useBulkAssign();
  const noteId = useId();

  const [techId, setTechId] = useState('');
  const [priority, setPriority] = useState(KEEP);
  const [note, setNote] = useState('');
  const tech = fit.find((t) => String(t.id) === techId);
  const one = jobs.length === 1 ? jobs[0] : null;
  const nobody = one ? 'Nobody covers this section here'
    : new Set(jobs.map((t) => t.trade.id)).size > 1 ? 'Pick jobs from one section at a time' : 'Nobody covers every job picked';

  const submit = async () => {
    if (!tech) return;
    const result = await assign({
      jobs,
      assignee: { id: tech.id, full_name: tech.full_name },
      priorityId: priority === KEEP ? undefined : Number(priority),
      note,
    });
    if (result) onResult(result);
  };

  const field = (label: ReactNode, control: ReactNode) => (
    <div className={stacked ? 'flex flex-col gap-1.5' : 'flex items-center gap-2.5'}>
      <span className={stacked ? 'text-detail font-semibold' : 'text-text-muted'}>{label}</span>
      {control}
    </div>
  );
  const picker = stacked ? 'w-full' : 'h-9 w-auto gap-1.5 px-3 font-semibold [&_svg]:size-3.5';

  return (
    <div className={cn('flex', stacked ? 'flex-col gap-3.5' : 'items-center gap-2.5')}>
      {field('Assign to', (
        <Select value={techId} onValueChange={setTechId}>
          <SelectTrigger aria-label="Assign to" className={picker} disabled={fit.length === 0}>
            <SelectValue placeholder={loading ? 'Loading…' : fit.length ? 'Pick a technician' : nobody} />
          </SelectTrigger>
          <SelectContent>
            {fit.map((t) => (
              <SelectItem key={t.id} value={String(t.id)}>
                {t.full_name} · {t.active} active
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ))}
      {field('Priority', (
        <Select value={priority} onValueChange={setPriority}>
          <SelectTrigger aria-label="Priority" className={picker}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={KEEP}>{one?.priority ? `Keep ${one.priority.name}` : 'Keep each'}</SelectItem>
            {[...priorities].sort((a, b) => b.rank - a.rank).map((p) => (
              <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      ))}
      <div className={cn(stacked && 'flex flex-col gap-1.5')}>
        {stacked && <label htmlFor={noteId} className="text-detail font-semibold">Handover note (optional)</label>}
        <Input
          id={noteId}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          aria-label="Handover note"
          placeholder={stacked ? 'What the technician should know' : 'Handover note (optional)'}
          className={cn(FIELD, 'px-2.5', !stacked && 'w-57.5')}
        />
      </div>
      <Button onClick={submit} disabled={!tech || busy}>{busy ? 'Assigning…' : `Assign ${plural(jobs.length, 'job')}`}</Button>
    </div>
  );
}
