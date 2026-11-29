import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { DialogActions } from '@/components/shared/forms/DialogActions';
import { useEscalationStatus, useRunEscalations } from '@/hooks/useEscalations';
import { previewEscalations } from '@/lib/api/tickets';
import { ESCALATION_LEVEL, ESCALATION_SCHEDULE } from '@/constants/roles';
import type { EscalationRun, EscalationStatus } from '@/types';
import { age, formatDateTime } from '@/utils/date';
import { cn } from '@/lib/utils';


/** How a run that has not finished reads in its Took column. */
const OUTCOME = {
  failed: 'Failed',
  running: 'Running…',
  did_not_finish: 'Did not finish',
} as const;

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** Whether the scheduled escalation check is alive, in one line, with a preview of what it would move and the way to run it by hand.
 *  Its recent runs open on demand; how to schedule it shows while nothing runs it. Every figure comes from `/escalations/`. */
export default function EscalationCheck() {
  const { status, loading, error } = useEscalationStatus();
  const run = useRunEscalations();
  const [previewing, setPreviewing] = useState(false);
  const [showRuns, setShowRuns] = useState(false);

  const runNow = () =>
    run.mutate(undefined, {
      onSuccess: (r) => {
        const moved = `${r.to_hos} to the HOS, ${r.to_hod} to the HOD`;
        if (r.error) toast.warning(`Escalation check ran (${moved}), but skipped tickets it could not move: see Recent runs.`);
        else toast.success(`Escalation check ran: ${moved}.`);
        setPreviewing(false);
      },
      onError: () => toast.error('The escalation check failed. The run is recorded with its error.'),
    });

  if (error) return <p className="text-detail text-tone-red">The escalation check could not be loaded.</p>;
  if (loading || !status) return <Skeleton className="h-14 w-full rounded-lg" />;

  const look = ESCALATION_SCHEDULE[status.state];
  const last = status.last_run?.finished_at;
  return (
    <section aria-label="Escalation check" className="flex flex-col gap-3 rounded-lg border border-card-border bg-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-3 text-detail text-text-muted">
        <h2 className="text-sm font-bold text-text">Escalation check</h2>
        <span className={cn('inline-flex h-5.5 items-center rounded-full px-2.25 text-xs font-semibold', look.alert ? 'bg-pill-overdue-bg text-pill-overdue' : 'bg-pill-resolved-bg text-pill-resolved')}>{look.label}</span>
        <span>Every {status.interval_minutes} minutes</span>
        <span>{last ? `Last run ${clock(last)}, ${age(last)} ago` : status.state === 'running' ? 'First run in progress' : 'No run has finished'}</span>
        <span>Due now: <span>{status.due.hos || status.due.hod ? `${status.due.hos} to the HOS · ${status.due.hod} to the HOD` : 'None'}</span></span>
        <span className="flex-1" />
        {status.runs.length > 0 && (
          <Button variant="ghost" className="h-8" aria-expanded={showRuns} onClick={() => setShowRuns(!showRuns)}>Recent runs</Button>
        )}
        <Button variant="outline" className="h-8" onClick={() => setPreviewing(true)}>Preview</Button>
        <Button variant="outline" className="h-8" onClick={runNow} disabled={run.isPending}>{run.isPending ? 'Running…' : 'Run now'}</Button>
      </div>

      {look.alert && <p className="text-detail text-pill-overdue">{problem(status)}</p>}
      {(status.state === 'never' || status.state === 'stale') && (
        <p className="rounded-lg bg-row-group px-3 py-2.5 text-detail text-text-body">
          To schedule it on the Windows server, run <code className="font-mono text-xs">scripts\windows\register-escalation-task.ps1</code> once
          in an elevated PowerShell. Task Scheduler then runs <code className="font-mono text-xs">manage.py process_auto_escalations</code> every{' '}
          {status.interval_minutes} minutes, and this line turns green on its first run.
        </p>
      )}
      {showRuns && <RecentRuns runs={status.runs} staleAfter={status.stale_after_minutes} />}

      <PreviewDialog open={previewing} onClose={() => setPreviewing(false)} onRun={runNow} running={run.isPending} />
    </section>
  );
}

/** What is wrong with the schedule, when something is. */
function problem(status: EscalationStatus): string {
  if (status.state === 'never') return 'Nothing runs it yet, so no ticket climbs to the HOS or the HOD on its own.';
  if (status.state === 'stale') return `No run has started in the last ${status.stale_after_minutes} minutes, so the schedule has stopped.`;
  return 'The schedule runs, but its runs are failing or not finishing: see Recent runs.';
}

function RecentRuns({ runs, staleAfter }: { runs: EscalationRun[]; staleAfter: number }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">Recent runs</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="p-2 font-medium">When</th>
              <th className="p-2 font-medium">Started by</th>
              <th className="p-2 text-right font-medium">To the HOS</th>
              <th className="p-2 text-right font-medium">To the HOD</th>
              <th className="p-2 text-right font-medium">Took</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="p-2">{formatDateTime(r.started_at)}</td>
                <td className="p-2">{r.scheduled ? 'Schedule' : (r.started_by ?? 'Command line')}</td>
                <td className="p-2 text-right">{r.to_hos}</td>
                <td className="p-2 text-right">{r.to_hod}</td>
                <td className={cn('p-2 text-right', r.outcome === 'finished' ? 'text-muted-foreground' : 'font-medium text-red-700')}>
                  {r.outcome === 'finished' ? `${r.seconds}s` : OUTCOME[r.outcome]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {runs.some((r) => r.error) && (
        <p className="mt-2 text-xs text-red-700">Latest failure: {runs.find((r) => r.error)?.error}</p>
      )}
      <p className="mt-2 text-xs text-muted-foreground">The card turns red if no run starts for {staleAfter} minutes, or if runs fail.</p>
    </div>
  );
}

function PreviewDialog({ open, onClose, onRun, running }: {
  open: boolean;
  onClose: () => void;
  onRun: () => void;
  running: boolean;
}) {
  // Read fresh each time it opens, so the list is what a run now would move.
  const { data, isLoading, error } = useQuery({
    queryKey: ['escalations', 'preview'],
    queryFn: previewEscalations,
    enabled: open,
    staleTime: 0,
    gcTime: 0,
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>What a run would move now</DialogTitle>
          <DialogDescription>Nothing has changed yet. Run now moves these and notifies, as the schedule would.</DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : error ? (
          <p className="text-sm text-destructive">The preview could not be loaded.</p>
        ) : !data?.count ? (
          <p className="py-4 text-sm text-muted-foreground">Nothing is due to climb.</p>
        ) : (
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-sm" aria-label="Tickets that would climb">
              <tbody>
                {data.tickets.map((t) => (
                  <tr key={t.id} className="border-t first:border-t-0">
                    <td className="p-2 font-mono text-xs">{t.ticket_no}</td>
                    <td className="p-2 text-muted-foreground">{t.campus}</td>
                    <td className="p-2 text-right">
                      {ESCALATION_LEVEL[t.from_level].short} → <span className="font-medium">{ESCALATION_LEVEL[t.to_level].short}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <DialogActions onCancel={onClose} onSubmit={onRun} pending={running} pendingLabel="Running…" submitLabel="Run now" />
      </DialogContent>
    </Dialog>
  );
}
