import { useEffect, useState } from 'react';
import { Check, Info, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { floatingBarClass } from '@/components/shared/data/floatingBar';
import { useBulkAssign } from '@/hooks/tickets/useBulkAssign';
import { useUIStore } from '@/stores/uiStore';
import { cn } from '@/lib/utils';
import type { BulkResult } from '@/types';
import { plural } from '@/utils/format';

const SHOWN_SECONDS = 8;

/** What a bulk action did: how many jobs changed, Undo while it lasts, and why any job was left alone. */
export function ResultToast({ result, onResult, onDone }: {
  result: BulkResult;
  /** A retry's result, which replaces this one. */
  onResult: (result: BulkResult) => void;
  onDone: () => void;
}) {
  const sidebarOpen = useUIStore((s) => s.sidebarOpen);
  const { assign, undo, busy } = useBulkAssign();
  const [left, setLeft] = useState(result.undo_seconds ?? SHOWN_SECONDS);
  const [shownFor, setShownFor] = useState(result);
  if (shownFor !== result) {
    setShownFor(result);
    setLeft(result.undo_seconds ?? SHOWN_SECONDS);
  }

  useEffect(() => {
    if (left <= 0) {
      onDone();
      return;
    }
    const timer = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [left, onDone]);

  const done = result.jobs.filter((j) => j.ok).length;
  const failed = result.jobs.filter((j) => !j.ok);
  const name = result.assignee.full_name;
  const first = name.split(' ')[0];

  const retry = async (id: number) => {
    const next = await assign({ jobs: [{ id, assigned_to: null }], assignee: result.assignee, force: true });
    if (next) onResult(next);
  };

  return (
    <div role="status" className={cn(floatingBarClass(sidebarOpen), 'bottom-6 flex w-163 max-w-[calc(100vw-2rem)] flex-col gap-2.5 rounded-[14px] px-4 py-3.5 leading-natural')}>
      <div className="flex items-center gap-3">
        <span className={cn('inline-flex size-6.5 shrink-0 items-center justify-center rounded-full text-white', done ? 'bg-tone-green' : 'bg-tone-red')} aria-hidden>
          {done ? <Check className="size-3.5" strokeWidth={2.5} /> : <X className="size-3.5" strokeWidth={2.5} />}
        </span>
        <span className="flex-1 text-sm font-bold">
          {done === result.jobs.length ? plural(done, 'job') : `${done} of ${result.jobs.length} jobs`} assigned to {name}
        </span>
        {result.undo_token && (
          <>
            <Button variant="outline" size="sm" disabled={busy} onClick={async () => { if (await undo(result.undo_token!)) onDone(); }} className="h-7.5">Undo</Button>
            <span className="text-xs tabular-nums text-text-muted">{left}s</span>
          </>
        )}
      </div>
      {failed.map((job) => (
        <div key={job.id} className="flex items-center gap-3 rounded-[10px] bg-subtle px-3 py-2.5">
          <Info className="size-4 shrink-0 text-tone-red" aria-hidden />
          <span className="flex-1 text-text-body">
            {job.ticket_no ? <span className="font-mono text-xs">{job.ticket_no}</span> : 'A job'} was not changed. {job.reason}
          </span>
          {job.holder && (
            <button
              type="button"
              disabled={busy}
              onClick={() => retry(job.id)}
              className="shrink-0 font-semibold text-link hover:underline"
            >
              Assign to {first} anyway
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
