import { useEffect, useState } from 'react';
import { Check, Info, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useBulkAssign } from '@/hooks/tickets/useBulkAssign';
import type { ShownResult } from '@/hooks/tickets/useBulkResult';
import { useUIStore } from '@/stores/uiStore';
import { cn } from '@/lib/utils';
import type { BulkJobResult, BulkResult } from '@/types';
import { plural } from '@/utils/format';

/** What a bulk assign did: how many tickets changed, Undo while it lasts, and why any was left alone. */
export function ResultToast({ result: { jobs, until }, onRetried, onUndone, onDone }: {
  result: ShownResult;
  /** A job left alone was assigned after all. */
  onRetried: (result: BulkResult) => void;
  onUndone: (token: string) => void;
  onDone: () => void;
}) {
  const sidebarOpen = useUIStore((s) => s.sidebarOpen);
  const { assign, undo, busy } = useBulkAssign();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => {
      if (Date.now() >= until) onDone();
      else setNow(Date.now());
    }, 250);
    return () => clearInterval(timer);
  }, [until, onDone]);

  const done = jobs.filter((j) => j.ok).length;
  const failed = jobs.filter((j) => !j.ok);
  const technicians = new Map(jobs.map((j) => [j.assignee.id, j.assignee.full_name]));
  const name = technicians.size === 1 ? [...technicians.values()][0] : plural(technicians.size, 'technician');
  const tokens = [...new Set(jobs.flatMap((j) => j.token ?? []))];

  const undoAll = async () => {
    for (const token of tokens) {
      if (!(await undo(token))) return;
      onUndone(token);
    }
  };
  const retry = async ({ id, assignee }: BulkJobResult) => {
    const next = await assign([{ job: { id, assigned_to: null }, to: assignee.id }], { force: true });
    if (next) onRetried(next);
  };

  return (
    <div role="status" className={cn(
      // Centred on the page beside the sidebar; on a phone it clears the strip of bulk actions.
      'fixed bottom-6 left-1/2 z-40 flex w-163 max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col gap-2.5 rounded-[14px] border border-control-border bg-card px-4 py-3.5 text-ui leading-natural text-text shadow-float max-sm:bottom-20',
      sidebarOpen ? 'sm:ml-30.75' : 'sm:ml-9',
    )}>
      <div className="flex items-center gap-3">
        <span className={cn('inline-flex size-6.5 shrink-0 items-center justify-center rounded-full text-white', done ? 'bg-tone-green' : 'bg-tone-red')} aria-hidden>
          {done ? <Check className="size-3.5" strokeWidth={2.5} /> : <X className="size-3.5" strokeWidth={2.5} />}
        </span>
        <span className="flex-1 text-sm font-bold">
          {done === jobs.length ? plural(done, 'ticket') : `${done} of ${jobs.length} tickets`} assigned to {name}
        </span>
        {tokens.length > 0 && (
          <>
            <Button variant="outline" size="sm" disabled={busy} onClick={undoAll} className="h-7.5">Undo</Button>
            <span className="text-xs tabular-nums text-text-muted">{Math.ceil((until - now) / 1000)}s</span>
          </>
        )}
      </div>
      {failed.map((job) => (
        <div key={job.id} className="flex items-center gap-3 rounded-[10px] bg-subtle px-3 py-2.5">
          <Info className="size-4 shrink-0 text-tone-red" aria-hidden />
          <span className="flex-1 text-text-body">
            {job.ticket_no || 'A ticket'} was not changed. {job.reason}
          </span>
          {job.holder && (
            <button
              type="button"
              disabled={busy}
              onClick={() => retry(job)}
              className="shrink-0 font-semibold text-link hover:underline"
            >
              Assign to {job.assignee.full_name.split(' ')[0]} anyway
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
