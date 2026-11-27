import { useState } from 'react';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useFitTechnicians } from '@/hooks/useTechnicians';
import { useTicketFilterOptions } from '@/hooks/tickets/useTickets';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { useAuthStore } from '@/stores/authStore';
import { startWork, updateTicketStatus } from '@/lib/api/tickets';
import { drfMessages } from '@/utils/handleDRFError';
import { usePriorities } from '@/hooks/usePriorities';
import { useBulkAssign } from '@/hooks/tickets/useBulkAssign';
import { useUIStore } from '@/stores/uiStore';
import { floatingBarClass } from '@/components/shared/data/floatingBar';
import { cn } from '@/lib/utils';
import type { BulkResult, Ticket } from '@/types';

const KEEP = 'keep';

/**
 * The one place to act on many jobs. The HOS assigns the ticked jobs to a
 * technician, at one priority or each its own, with a handover note; only
 * technicians who cover every ticked job's trade at its campus are offered.
 * The technician starts, holds or resolves their own ticked jobs.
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
          {fit.map((t) => (
            <SelectItem key={t.id} value={String(t.id)}>
              {t.full_name}{t.active != null ? ` · ${t.active} active` : ''}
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

type Move = 'start' | 'hold' | 'resolve';

/** Which of the ticked jobs a move applies to: start what is assigned, hold or resolve what is under way. */
const MOVES_FROM: Record<Move, Ticket['status']> = { start: 'assigned', hold: 'in_progress', resolve: 'in_progress' };
const DONE: Record<Move, string> = { start: 'Started', hold: 'Put on hold', resolve: 'Resolved' };

/** The technician's bar: Start at once; Hold asks the reason, Resolve what was done, for every job it applies to. */
function WorkBar({ jobs, onClear }: { jobs: Ticket[]; onClear: () => void }) {
  const sidebarOpen = useUIStore((s) => s.sidebarOpen);
  const me = useAuthStore((s) => s.user?.id);
  const invalidate = useTicketInvalidate();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<'hold' | 'resolve' | null>(null);
  const [reason, setReason] = useState('');
  const [text, setText] = useState('');
  const { pendingReasons } = useTicketFilterOptions(asking === 'hold');

  const mine = jobs.filter((t) => t.assigned_to?.id === me);
  const fits = (move: Move) => mine.filter((t) => t.status === MOVES_FROM[move]);

  async function run(move: Move) {
    const targets = fits(move);
    if (targets.length === 0) {
      toast.info('None of the ticked jobs is yours and waiting to start.');
      return;
    }
    setBusy(true);
    const refused: string[] = [];
    for (const t of targets) {
      try {
        if (move === 'start') await startWork(t.id);
        else if (move === 'hold') await updateTicketStatus(t.id, 'pending', text.trim(), reason, text.trim());
        else await updateTicketStatus(t.id, 'resolved', text.trim());
      } catch (error) {
        refused.push(`${t.ticket_no}: ${drfMessages(error).join(' ') || 'the server refused it.'}`);
      }
    }
    invalidate();
    setBusy(false);
    setAsking(null);
    setReason('');
    setText('');
    const done = targets.length - refused.length;
    const skipped = jobs.length - targets.length;
    if (done) toast.success(`${DONE[move]} ${done} job${done === 1 ? '' : 's'}.`);
    if (refused.length) toast.error(refused.join(' '));
    if (skipped) toast.info(`${skipped} left as ${skipped === 1 ? 'it was' : 'they were'}: ${move === 'start' ? 'already started or not yours' : 'not in progress, or not yours'}.`);
    onClear();
  }

  const ready = asking === 'hold' ? reason !== '' : text.trim().length >= 3;
  const ask = (move: 'hold' | 'resolve', label: string) => (
    <Popover open={asking === move} onOpenChange={(open) => setAsking(open ? move : null)}>
      <PopoverTrigger asChild>
        <Button variant="outline" disabled={busy} className="h-10 border-dark-line bg-transparent text-white hover:bg-dark-raised hover:text-white">{label}</Button>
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
          <Textarea id="bulk-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} className="resize-none text-ui" />
        </div>
        {fits(move).length === 0 ? (
          <p className="text-detail text-text-muted">None of the ticked jobs is yours and in progress.</p>
        ) : (
          <Button disabled={!ready || busy} onClick={() => run(move)}>
            {label} {fits(move).length} job{fits(move).length === 1 ? '' : 's'}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );

  return (
    <div role="toolbar" aria-label="Bulk actions" className={cn(floatingBarClass(sidebarOpen),
      'flex items-center gap-2 whitespace-nowrap py-2 pl-3.5 pr-2 max-sm:inset-x-3 max-sm:bottom-4 max-sm:translate-x-0 max-sm:rounded-[14px]')}>
      <span className="flex-1 text-sm font-semibold sm:mr-2">{jobs.length} selected</span>
      {ask('hold', 'Hold')}
      {ask('resolve', 'Resolve')}
      <Button className="h-10" disabled={busy} onClick={() => run('start')}>Start</Button>
      <Button variant="ghost" size="icon" onClick={onClear} aria-label="Clear selection" className="size-8 text-dark-muted hover:bg-dark-raised hover:text-white max-sm:hidden">
        <X />
      </Button>
    </div>
  );
}
