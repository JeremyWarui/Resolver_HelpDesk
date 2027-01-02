import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Panel, PanelRow } from '@/components/shared/data/Panel';
import { FormWarning } from '@/components/shared/forms/Field';
import { Pill } from '@/components/shared/ticket/Pill';
import { ESCALATION_SCHEDULE } from '@/constants/roles';
import { useEscalationStatus, useRunEscalations } from '@/hooks/useEscalations';
import type { EscalationRun, EscalationStatus } from '@/types';
import { moment } from '@/utils/date';
import { plural } from '@/utils/format';

/** What a run did: "3 jobs went to the HOS, 1 to the HOD", or why it did not finish. */
function outcome(r: EscalationRun): string {
  if (r.outcome === 'running') return 'Running now';
  if (r.outcome === 'did_not_finish') return 'Did not finish';
  if (r.outcome === 'failed') return `Failed: ${r.error}`;
  const [first, second] = ([[r.to_hos, 'HOS'], [r.to_hod, 'HOD']] as const).filter(([n]) => n > 0);
  return first ? `${plural(first[0], 'job')} went to the ${first[1]}${second ? `, ${second[0]} to the ${second[1]}` : ''}` : 'Nothing to move';
}

/** What is wrong with the schedule, and what puts it right. */
function wrong(status: EscalationStatus): string {
  if (status.state === 'failing') return 'The schedule runs, but its last run failed.';
  return `${status.state === 'never' ? 'It is not scheduled on this server.' : `No run has started for ${status.stale_after_minutes} minutes.`} On the Windows server, run scripts\\windows\\register-escalation-task.ps1 as an administrator.`;
}

/** Whether the scheduled check that moves overdue tickets up is running, its last runs, and a way to run it now. */
export default function EscalationCheck() {
  const { status, error } = useEscalationStatus();
  const run = useRunEscalations();
  const look = status && ESCALATION_SCHEDULE[status.state];
  const runNow = () => run.mutate(undefined, {
    onSuccess: (r) => (r.error ? toast.warning(outcome(r)) : toast.success(`${outcome(r)}.`)),
    onError: () => toast.error('The check did not run.'),
  });
  return (
    <Panel title="Escalation check" right={look && <Pill tone={look.alert ? 'overdue' : 'resolved'}>{look.label}</Pill>}>
      <PanelRow title={status ? `Every ${status.interval_minutes} minutes` : error ? 'It could not be loaded' : 'Loading…'} sub="Moves overdue tickets up to the HOS, then the HOD"
        right={<Button size="sm" variant="outline" disabled={run.isPending} onClick={runNow}>Run now</Button>} />
      {status && look?.alert && <div className="border-t border-divider px-4 py-3"><FormWarning>{wrong(status)}</FormWarning></div>}
      {status?.runs.map((r) => <PanelRow key={r.id} title={outcome(r)} sub={`${moment(r.started_at)}${r.scheduled ? '' : `, by ${r.started_by ?? 'the command line'}`}`} />)}
    </Panel>
  );
}
