import { useState } from 'react';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { AREA, FIELD } from '@/components/shared/forms/field';
import { useFitTechnicians } from '@/hooks/useTechnicians';
import { useTicketFilterOptions } from '@/hooks/tickets/useTickets';
import { usePriorities } from '@/hooks/usePriorities';
import { useBulkAssign } from '@/hooks/tickets/useBulkAssign';
import { useBulkMove } from '@/hooks/tickets/useBulkMove';
import { useUIStore } from '@/stores/uiStore';
import { floatingBarClass } from '@/components/shared/data/floatingBar';
import { cn } from '@/lib/utils';
import type { BulkResult, Ticket } from '@/types';
import { plural } from '@/utils/format';

const KEEP = 'keep';

/**
 * Acts on every ticked job at once: the HOS assigns them, the technician starts, holds or resolves them.
 * The HOS is offered only technicians who cover every ticked job.
 */
export function BulkBar({ mode, jobs, onClear, onResult }: {
  mode: 'assign' | 'work';
  jobs: Ticket[];
  onClear: () => void;
  onResult: (result: BulkResult) => void;
}) {
  return mode === 'work' ? <WorkBar jobs={jobs} onClear={onClear} /> : <AssignBar jobs={jobs} onClear={onClear} onResult={onResult} />;
}

function AssignBar({ jobs, onClear, onResult }: {
  jobs: Ticket[];
  onClear: () => void;
  onResult: (result: BulkResult) => void;
}) {
  const sidebarOpen = useUIStore((s) => s.sidebarOpen);
  const fit = useFitTechnicians(jobs);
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

  const picker = 'h-9 w-auto gap-1.5 px-3 font-semibold [&_svg]:size-3.5';
  return (
    <div role="toolbar" aria-label="Bulk actions" className={cn(floatingBarClass(sidebarOpen), 'flex items-center gap-2.5 whitespace-nowrap py-2 pl-4 pr-2')}>
      <span className="font-semibold">{n} selected</span>
      <span aria-hidden className="h-5 w-px bg-control-border" />
      <span className="text-text-muted">Assign to</span>
      <Select value={techId} onValueChange={setTechId}>
        <SelectTrigger aria-label="Assign to" className={picker} disabled={fit.length === 0}>
          <SelectValue placeholder={fit.length ? 'Pick a technician' : 'Nobody covers every job picked'} />
        </SelectTrigger>
        <SelectContent>
          {fit.map((t) => (
            <SelectItem key={t.id} value={String(t.id)}>
              {t.full_name} · {t.active} active
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="text-text-muted">Priority</span>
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
      <Input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        aria-label="Handover note"
        placeholder="Handover note (optional)"
        className={cn(FIELD, 'w-57.5 px-2.5')}
      />
      <Button onClick={submit} disabled={!tech || busy}>{busy ? 'Assigning…' : `Assign ${plural(n, 'job')}`}</Button>
      <ClearButton onClick={onClear} />
    </div>
  );
}

/** The technician's bar. Start acts at once; Hold asks the reason and Resolve asks what was done. */
function WorkBar({ jobs, onClear }: { jobs: Ticket[]; onClear: () => void }) {
  const sidebarOpen = useUIStore((s) => s.sidebarOpen);
  const { jobsFor, run, busy } = useBulkMove(jobs);

  const start = async () => {
    if (jobsFor('start').length === 0) {
      toast.info('None of the ticked jobs is yours and waiting to start.');
      return;
    }
    await run('start');
    onClear();
  };
  const send = async (move: 'hold' | 'resolve', words: string, reason: string) => {
    await run(move, { words, reason });
    onClear();
  };

  return (
    <div role="toolbar" aria-label="Bulk actions" className={cn(floatingBarClass(sidebarOpen),
      'flex items-center gap-2 whitespace-nowrap py-2 pl-3.5 pr-2 max-sm:inset-x-3 max-sm:bottom-4 max-sm:translate-x-0 max-sm:rounded-[14px]')}>
      <span className="flex-1 text-sm font-semibold sm:mr-2">{jobs.length} selected</span>
      <AskButton move="hold" label="Hold" count={jobsFor('hold').length} busy={busy} onSend={send} />
      <AskButton move="resolve" label="Resolve" count={jobsFor('resolve').length} busy={busy} onSend={send} />
      <Button className="h-10" disabled={busy} onClick={start}>Start</Button>
      <ClearButton onClick={onClear} className="max-sm:hidden" />
    </div>
  );
}

/** Hold or Resolve, with the short form each needs. `count` is how many ticked jobs it applies to. */
function AskButton({ move, label, count, busy, onSend }: {
  move: 'hold' | 'resolve';
  label: string;
  count: number;
  busy: boolean;
  onSend: (move: 'hold' | 'resolve', words: string, reason: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [words, setWords] = useState('');
  const { pendingReasons } = useTicketFilterOptions(open && move === 'hold');
  const ready = move === 'hold' ? reason !== '' : words.trim().length >= 3;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" disabled={busy} className="h-10">{label}</Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="flex w-80 flex-col gap-2.5 p-3.5">
        {move === 'hold' && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="bulk-reason" className="text-detail font-semibold">Waiting for</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger id="bulk-reason"><SelectValue placeholder="Pick a reason" /></SelectTrigger>
              <SelectContent>
                {pendingReasons.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="bulk-text" className="text-detail font-semibold">{move === 'hold' ? 'Details' : 'What was done'}</Label>
          <Textarea id="bulk-text" rows={3} value={words} onChange={(e) => setWords(e.target.value)} className={AREA} />
        </div>
        {count === 0 ? (
          <p className="text-detail text-text-muted">None of the ticked jobs is yours and in progress.</p>
        ) : (
          <Button disabled={!ready || busy} onClick={() => onSend(move, words.trim(), reason)}>{label} {plural(count, 'job')}</Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function ClearButton({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <Button variant="ghost" size="icon" onClick={onClick} aria-label="Clear selection" className={cn('size-8 text-text-muted', className)}>
      <X />
    </Button>
  );
}
