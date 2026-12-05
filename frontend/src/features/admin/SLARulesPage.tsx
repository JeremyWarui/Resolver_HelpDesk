import { useState } from 'react';
import { toast } from 'sonner';
import { Info } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { FigureTable, type FigureColumn } from '@/components/shared/data/FigureTable';
import { Panel } from '@/components/shared/data/Panel';
import { Pill } from '@/components/shared/ticket/Pill';
import { SideField, SideForm } from '@/components/shared/forms/SideForm';
import { useAnalytics } from '@/hooks/useAnalytics';
import { usePriorities, useUpdatePriority } from '@/hooks/usePriorities';
import { useSetupEdit } from '@/hooks/useSetupEdit';
import { formatMinutes } from '@/utils/date';
import { drfMessages } from '@/utils/handleDRFError';
import { roundPct } from '@/utils/format';
import type { Priority } from '@/types';
import EscalationCheck from './EscalationCheck';

/** The four durations, in the order they fire, each counted from when the clock last started. */
const FIELDS = [
  { key: 'response_minutes', label: 'Assign within', measures: 'Raised to first assignment' },
  { key: 'resolution_minutes', label: 'Resolve within', measures: 'Raised to resolved' },
  { key: 'escalate_to_hos_minutes', label: 'Goes to the HOS after', measures: 'Raised to climbing to the HOS' },
  { key: 'escalate_to_hod_minutes', label: 'Goes to the HOD after', measures: 'Raised to climbing to the HOD' },
] as const;

type Field = (typeof FIELDS)[number]['key'];

/** The window the on-time share is read over. */
const ON_TIME_DAYS = 90;

/** When a job reaches the HOD, said against its resolution target. */
function toHod(p: Priority): string {
  const past = p.escalate_to_hod_minutes - p.resolution_minutes;
  return past > 0 ? `${formatMinutes(past)} past target` : past === 0 ? 'At the target' : `${formatMinutes(-past)} before target`;
}

/**
 * SLA Rules (N4): each priority's targets, the share of jobs at it finished
 * on time, and whether the scheduled escalation check is alive. A priority
 * opens in the side form with its four times, the HOS threshold among them.
 */
export default function SLARulesPage() {
  const { priorities, loading } = usePriorities();
  const { data: onTime } = useAnalytics({ days: ON_TIME_DAYS, group_by: 'priority' });
  const { editing, open, close } = useSetupEdit();
  const pct = (p: Priority) => onTime?.breakdown.find((r) => Number(r.key) === p.rank)?.resolution_sla_pct;
  const columns: FigureColumn<Priority>[] = [
    { header: 'Priority', track: '160px', cell: (p) => <Pill priority={p} /> },
    { header: 'Assign within', track: 'minmax(0,1fr)', cell: (p) => <span className="font-semibold tabular-nums">{formatMinutes(p.response_minutes)}</span> },
    { header: 'Resolve within', track: 'minmax(0,1fr)', cell: (p) => <span className="font-semibold tabular-nums">{formatMinutes(p.resolution_minutes)}</span> },
    { header: 'Goes to the HOD after', track: 'minmax(0,1fr)', cell: (p) => <span className="tabular-nums">{toHod(p)}</span> },
    { header: 'Jobs on time', track: '140px', cell: (p) => <span className="text-text-muted">{roundPct(pct(p))}</span> },
  ];
  const row = typeof editing === 'number' ? priorities.find((p) => p.id === editing) ?? null : null;

  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <Panel title="Targets for every campus and trade" right={<span className="text-detail text-text-muted">On time over the last {ON_TIME_DAYS} days</span>}>
        <FigureTable label="Priorities" columns={columns} tall rows={loading ? null : [...priorities].sort((a, b) => b.rank - a.rank)}
          rowKey={(p) => p.id} onOpen={(p) => open(p.id)} current={typeof editing === 'number' ? editing : null}
          empty={{ title: 'No priorities', body: 'The seed sets four.' }} />
      </Panel>
      <p className="flex items-center gap-2 text-detail text-text-muted">
        <Info className="size-3.5" aria-hidden />New targets apply to jobs raised from now on. Escalation uses the new times at once.
      </p>
      <EscalationCheck />
      {row && <PriorityForm key={row.id} priority={row} onClose={close} />}
    </div>
  );
}

/** One priority's four durations, in minutes, each said back in words. The server refuses an escalation before its target. */
function PriorityForm({ priority, onClose }: { priority: Priority; onClose: () => void }) {
  const update = useUpdatePriority();
  const [draft, setDraft] = useState<Record<Field, string>>(() => Object.fromEntries(FIELDS.map((f) => [f.key, String(priority[f.key])])) as Record<Field, string>);
  const parsed = (k: Field) => parseInt(draft[k], 10);

  async function save() {
    if (FIELDS.some((f) => !(parsed(f.key) >= 1))) return toast.error('Every duration is a positive number of minutes');
    try {
      await update.mutateAsync({ id: priority.id, changes: Object.fromEntries(FIELDS.map((f) => [f.key, parsed(f.key)])) });
      toast.success(`${priority.name} saved`);
      onClose();
    } catch (error) {
      toast.error(drfMessages(error).join(' ') || 'The priority could not be saved');
    }
  }

  return (
    <SideForm title={priority.name} subtitle="Minutes, counted from when the job was raised or reopened" saving={update.isPending} submitLabel="Save changes" onSubmit={save} onClose={onClose}>
      {FIELDS.map((f) => (
        <SideField key={f.key} label={f.label} htmlFor={`priority-${f.key}`}>
          <Input id={`priority-${f.key}`} type="number" min={1} value={draft[f.key]} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} className="h-9" />
          <span className="text-xs text-text-muted">{f.measures}{parsed(f.key) >= 1 ? `: ${formatMinutes(parsed(f.key))}` : ''}</span>
        </SideField>
      ))}
    </SideForm>
  );
}
