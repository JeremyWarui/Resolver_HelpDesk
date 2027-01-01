import { useState } from 'react';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { PROMPT } from '@/constants/tickets';
import { AREA } from '@/components/shared/forms/field';
import { AssignDialog } from '@/components/shared/ticket/AssignDialog';
import { PriorityOptions } from '@/components/shared/ticket/AssignOptions';
import { useTicketFilterOptions } from '@/hooks/tickets/useTickets';
import { useBulkMove } from '@/hooks/tickets/useBulkMove';
import { useSetPriority } from '@/hooks/tickets/useSetPriority';
import { usePriorities } from '@/hooks/usePriorities';
import type { BulkResult, Ticket } from '@/types';
import { plural } from '@/utils/format';

/**
 * The strip that takes the filters' place while rows are ticked: a supervisor assigns them or sets their
 * priority, the technician starts, holds or resolves them. On a phone it floats at the foot of the screen.
 */
export function BulkBar({ mode, jobs, onClear, onResult }: {
  mode: 'assign' | 'work';
  jobs: Ticket[];
  onClear: () => void;
  onResult: (result: BulkResult) => void;
}) {
  return (
    <div role="toolbar" aria-label="Bulk actions"
      className="sticky top-11 z-10 flex min-h-12 items-center gap-2 rounded-sm bg-row-strip py-1.5 pr-1.5 pl-3.5 whitespace-nowrap max-sm:fixed max-sm:inset-x-3 max-sm:top-auto max-sm:bottom-4 max-sm:z-40 max-sm:shadow-float">
      <span className="flex-1 text-sm font-semibold">{jobs.length} selected</span>
      {mode === 'work' ? <WorkActions jobs={jobs} onClear={onClear} /> : <AssignActions jobs={jobs} onClear={onClear} onResult={onResult} />}
      <Button variant="ghost" size="icon" onClick={onClear} aria-label="Clear selection" className="size-8 text-text-muted"><X /></Button>
    </div>
  );
}

function AssignActions({ jobs, onClear, onResult }: { jobs: Ticket[]; onClear: () => void; onResult: (result: BulkResult) => void }) {
  const [assigning, setAssigning] = useState(false);
  const { priorities } = usePriorities();
  const { set, busy } = useSetPriority();

  const prioritise = async (id: string) => {
    const priority = priorities.find((p) => String(p.id) === id);
    if (!priority) return;
    await set(jobs, priority);
    onClear();
  };

  return (
    <>
      <Select value="" onValueChange={prioritise} disabled={busy}>
        <SelectTrigger aria-label="Set priority" className="w-36 text-ui"><SelectValue placeholder="Set priority" /></SelectTrigger>
        <SelectContent><PriorityOptions priorities={priorities} /></SelectContent>
      </Select>
      <Button onClick={() => setAssigning(true)}>Assign {plural(jobs.length, 'ticket')}</Button>
      {assigning && <AssignDialog tickets={jobs} onClose={() => setAssigning(false)} onResult={onResult} />}
    </>
  );
}

/** The technician's moves. Start acts at once; Hold asks the reason and Resolve asks what was done. */
function WorkActions({ jobs, onClear }: { jobs: Ticket[]; onClear: () => void }) {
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
    <>
      <AskButton move="hold" label="Hold" count={jobsFor('hold').length} busy={busy} onSend={send} />
      <AskButton move="resolve" label="Resolve" count={jobsFor('resolve').length} busy={busy} onSend={send} />
      <Button disabled={busy} onClick={start}>Start</Button>
    </>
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
        <Button variant="outline" disabled={busy}>{label}</Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-2.5 p-3.5">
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
          <Label htmlFor="bulk-text" className="text-detail font-semibold">{PROMPT[move]('')}</Label>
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
