import { useState } from 'react';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { AREA } from '@/components/shared/forms/field';
import { AssignForm } from '@/components/shared/ticket/AssignForm';
import { useTicketFilterOptions } from '@/hooks/tickets/useTickets';
import { useBulkMove } from '@/hooks/tickets/useBulkMove';
import { useUIStore } from '@/stores/uiStore';
import { floatingBarClass } from '@/components/shared/data/floatingBar';
import { cn } from '@/lib/utils';
import type { BulkResult, Ticket } from '@/types';
import { plural } from '@/utils/format';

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
  return (
    <div role="toolbar" aria-label="Bulk actions" className={cn(floatingBarClass(sidebarOpen), 'flex items-center gap-2.5 whitespace-nowrap py-2 pl-4 pr-2')}>
      <span className="font-semibold">{jobs.length} selected</span>
      <span aria-hidden className="h-5 w-px bg-control-border" />
      <AssignForm jobs={jobs} onResult={onResult} />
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
          <Label htmlFor="bulk-text" className="text-detail font-semibold">{move === 'hold' ? 'Details (optional)' : 'What was done (needed)'}</Label>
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
