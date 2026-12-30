import { useState } from 'react';
import { Pill } from '@/components/shared/ticket/Pill';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { FigureTable, type FigureColumn } from '@/components/shared/data/FigureTable';
import { DialogActions } from '@/components/shared/forms/DialogActions';
import { useEscalationPreview, useEscalationStatus, useRunEscalations } from '@/hooks/useEscalations';
import { ESCALATION_LEVEL, ESCALATION_SCHEDULE } from '@/constants/roles';
import type { EscalationMove, EscalationRun, EscalationStatus } from '@/types';
import { ago, clockTime, formatDateTime } from '@/utils/date';

/** How a run that has not finished reads in its Took column. */
const OUTCOME = {
  failed: 'Failed',
  running: 'Running…',
  did_not_finish: 'Did not finish',
} as const;

/** Whether the scheduled escalation check is running, with a preview, its recent runs, and a way to run it by hand. */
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
        <Pill tone={look.alert ? 'overdue' : 'resolved'}>{look.label}</Pill>
        <span>Every {status.interval_minutes} minutes</span>
        <span>{last ? `Last run ${clockTime(last, true)}, ${ago(last)}` : status.state === 'running' ? 'First run in progress' : 'No run has finished'}</span>
        <span>Due now: <span>{status.due.hos || status.due.hod ? `${status.due.hos} to the HOS · ${status.due.hod} to the HOD` : 'None'}</span></span>
        <span className="flex-1" />
        {status.runs.length > 0 && (
          <Button variant="ghost" className="h-8" aria-expanded={showRuns} onClick={() => setShowRuns(!showRuns)}>Recent runs</Button>
        )}
        <Button variant="outline" className="h-8" onClick={() => setPreviewing(true)}>Preview</Button>
        <Button variant="outline" className="h-8" onClick={runNow} disabled={run.isPending}>{run.isPending ? 'Running…' : 'Run now'}</Button>
      </div>

      {look.alert && <p className="text-detail text-pill-overdue">{problem(status)}</p>}
      {status.state === 'stale' && (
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
  if (status.state === 'never') return 'Not scheduled on this server. Use Run now to test, or schedule it at go-live.';
  if (status.state === 'stale') return `No run has started in the last ${status.stale_after_minutes} minutes, so the schedule has stopped.`;
  return 'The schedule runs, but its runs are failing or not finishing: see Recent runs.';
}

const RUN_COLUMNS: FigureColumn<EscalationRun>[] = [
  { header: 'When', track: 'minmax(0,1fr)', cell: (r) => formatDateTime(r.started_at) },
  { header: 'Started by', track: 'minmax(0,1fr)', cell: (r) => (r.scheduled ? 'Schedule' : r.started_by ?? 'Command line') },
  { header: 'To the HOS', track: '90px', right: true, cell: (r) => r.to_hos },
  { header: 'To the HOD', track: '90px', right: true, cell: (r) => r.to_hod },
  {
    header: 'Took', track: '110px', right: true, cell: (r) => (r.outcome === 'finished'
      ? <span className="text-text-muted">{r.seconds}s</span>
      : <span className="font-medium text-tone-red">{OUTCOME[r.outcome]}</span>),
  },
];

/** The latest runs, and the last error when one failed. */
function RecentRuns({ runs, staleAfter }: { runs: EscalationRun[]; staleAfter: number }) {
  const failure = runs.find((r) => r.error);
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">Recent runs</h3>
      <div className="overflow-x-auto">
        <div className="min-w-140">
          <FigureTable label="Recent runs" columns={RUN_COLUMNS} rows={runs} rowKey={(r) => r.id}
            empty={{ title: 'No runs yet', body: 'Each run shows here once it starts.' }} />
        </div>
      </div>
      {failure && <p className="text-xs text-tone-red">Latest failure: {failure.error}</p>}
      <p className="text-xs text-text-muted">The card turns red if no run starts for {staleAfter} minutes, or if runs fail.</p>
    </div>
  );
}

const MOVE_COLUMNS: FigureColumn<EscalationMove>[] = [
  { header: 'Ticket', track: '112px', cell: (t) => <span className="font-mono text-xs">{t.ticket_no}</span> },
  { header: 'Campus', track: 'minmax(0,1fr)', cell: (t) => t.campus },
  { header: 'Moves', track: '90px', right: true, cell: (t) => <>{ESCALATION_LEVEL[t.from_level].short} → <b className="font-medium">{ESCALATION_LEVEL[t.to_level].short}</b></> },
];

/** What a run now would move, with the button to run it. */
function PreviewDialog({ open, onClose, onRun, running }: {
  open: boolean;
  onClose: () => void;
  onRun: () => void;
  running: boolean;
}) {
  const { data, error } = useEscalationPreview(open);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>What a run would move now</DialogTitle>
          <DialogDescription>Nothing has changed yet. Run now moves these and notifies, as the schedule would.</DialogDescription>
        </DialogHeader>
        {error ? <p className="text-sm text-tone-red">The preview could not be loaded.</p> : (
          <div className="max-h-72 overflow-y-auto">
            <FigureTable label="Tickets that would climb" columns={MOVE_COLUMNS} rows={data?.tickets ?? null} rowKey={(t) => t.id}
              empty={{ title: 'Nothing is due to climb.', body: 'A run now would move no jobs.' }} />
          </div>
        )}
        <DialogActions onCancel={onClose} onSubmit={onRun} pending={running} pendingLabel="Running…" submitLabel="Run now" />
      </DialogContent>
    </Dialog>
  );
}
