import { useEffect, useState } from 'react';
import { Check, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { floatingBarClass } from '@/components/shared/data/floatingBar';
import { useBulkAssign } from '@/hooks/tickets/useBulkAssign';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { undoBulkAssign } from '@/lib/api/tickets';
import { useUIStore } from '@/stores/uiStore';
import { cn } from '@/lib/utils';
import type { BulkResult } from '@/types';

const SHOWN_SECONDS = 8;

/** A job's number as its card's rows say it: "/3" on a card, the whole number alone. */
const shortNo = (ticketNo: string) => (ticketNo.includes('/') ? ticketNo.slice(ticketNo.lastIndexOf('/')) : ticketNo);

/**
 * What a bulk action did: how many jobs changed, Undo while its window is
 * open, and each job left alone, with why and a way to do it anyway.
 */
export function ResultToast({ result, onResult, onDone }: {
  result: BulkResult;
  /** A retry's result, which replaces this one. */
  onResult: (result: BulkResult) => void;
  onDone: () => void;
}) {
  const sidebarOpen = useUIStore((s) => s.sidebarOpen);
  const { assign, busy } = useBulkAssign();
  const invalidate = useTicketInvalidate();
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

  const undo = async () => {
    await undoBulkAssign(result.undo_token!);
    invalidate();
    onDone();
  };

  return (
    <div role="status" className={cn(floatingBarClass(sidebarOpen), 'bottom-6 flex w-163 max-w-[calc(100vw-2rem)] flex-col gap-2.5 rounded-[14px] px-4 py-3.5 leading-natural')}>
      <div className="flex items-center gap-3">
        <span className="inline-flex size-6.5 shrink-0 items-center justify-center rounded-full bg-tone-green" aria-hidden>
          <Check className="size-3.5" strokeWidth={2.5} />
        </span>
        <span className="flex-1 text-sm font-bold">
          {done === result.jobs.length ? `${done} job${done === 1 ? '' : 's'}` : `${done} of ${result.jobs.length} jobs`} assigned to {name}
        </span>
        {result.undo_token && (
          <>
            <Button size="sm" onClick={undo} className="h-7.5 border border-dark-line bg-dark-raised hover:bg-dark-line">Undo</Button>
            <span className="text-xs tabular-nums text-dark-muted">{left}s</span>
          </>
        )}
      </div>
      {failed.map((job) => (
        <div key={job.id} className="flex items-center gap-3 rounded-[10px] bg-dark-raised px-3 py-2.5">
          <Info className="size-4 shrink-0 text-dark-danger" aria-hidden />
          <span className="flex-1 text-dark-text">
            {job.ticket_no ? <span className="font-mono text-xs">{shortNo(job.ticket_no)}</span> : 'A job'} was not changed. {job.reason}
          </span>
          {job.holder && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => onResult(await assign({ jobs: [{ id: job.id, assigned_to: null }], assignee: result.assignee, force: true }))}
              className="shrink-0 font-semibold text-dark-link hover:underline"
            >
              Assign to {first} anyway
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
