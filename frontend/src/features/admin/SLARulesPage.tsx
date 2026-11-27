import { useState } from 'react';
import { toast } from 'sonner';
import { Pause, RotateCcw, Timer, TrendingUp } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { SetupPage } from '@/components/shared/data/SetupPage';
import type { FigureColumn } from '@/components/shared/data/FigureTable';
import { Panel } from '@/components/shared/data/Panel';
import { Pill } from '@/components/shared/ticket/Pill';
import { SideField, SideForm } from '@/components/shared/forms/SideForm';
import { usePriorities, useUpdatePriority } from '@/hooks/usePriorities';
import { formatMinutes } from '@/utils/date';
import { drfMessages } from '@/utils/handleDRFError';
import type { Priority } from '@/types';
import EscalationCheck from './EscalationCheck';

/** The four durations, in the order they fire, each counted from when the clock last started. */
const FIELDS = [
  { key: 'response_minutes', label: 'Response', measures: 'Raised to first assignment' },
  { key: 'resolution_minutes', label: 'Resolution', measures: 'Raised to resolved' },
  { key: 'escalate_to_hos_minutes', label: 'To HOS', measures: 'Raised to climbing to the HOS' },
  { key: 'escalate_to_hod_minutes', label: 'To HOD', measures: 'Raised to climbing to the HOD' },
] as const;

type Field = (typeof FIELDS)[number]['key'];

const CLOCK_RULES = [
  { icon: Timer, title: 'Starts when raised, or reopened', text: 'Every duration counts from when the clock last started: when the ticket was raised, or when it was reopened. Time spent unassigned counts.' },
  { icon: Pause, title: 'A hold freezes it', text: 'Every target moves out by however long the hold lasted, so waiting on a part is not late.' },
  { icon: RotateCcw, title: 'Reopening restarts it', text: 'The clock starts again, and the hold and the assignee are cleared with it.' },
  { icon: TrendingUp, title: 'Escalation climbs', text: 'Technician, then HOS, then HOD, on each run of the escalation check. A vacant post is skipped and the ticket keeps climbing. The ladder is fixed.' },
];

/**
 * The SLA rules (A3's pattern): whether the scheduled escalation check is
 * alive, then a row per priority with its targets and escalation thresholds,
 * each edited in the side form. Every ticket opens at the lowest priority,
 * and the HOS sets the real one when they assign it.
 */
export default function SLARulesPage() {
  const { priorities, loading } = usePriorities();
  const lowest = Math.min(...priorities.map((p) => p.rank));
  const columns: FigureColumn<Priority>[] = [
    {
      header: 'Priority', track: 'minmax(0,1.3fr)', cell: (p) => (
        <span className="flex items-center gap-2">
          <Pill priority={p} />
          {p.rank === lowest && <span className="text-xs text-text-muted">New tickets start here</span>}
        </span>
      ),
    },
    ...FIELDS.map((f) => ({ header: f.label, track: 'minmax(0,1fr)', right: true as const, cell: (p: Priority) => formatMinutes(p[f.key]) })),
  ];

  return (
    <div className="flex flex-col">
      <div className="px-5 pt-4"><EscalationCheck /></div>
      <SetupPage
        label="Priorities"
        rows={loading ? null : [...priorities].sort((a, b) => a.rank - b.rank)}
        rowKey={(p) => p.id}
        chips={[{ key: 'all', label: 'All' }]}
        search={{ label: 'Search priorities', placeholder: 'Search priorities', text: (p) => p.name }}
        columns={columns}
        empty={{ title: 'No priorities', body: 'The seed sets four.' }}
        form={(row, close) => row && <PriorityForm priority={row} onClose={close} />}
      />
      <div className="px-5 pb-4">
        <Panel title="How the clock works">
          <div className="grid gap-5 px-4 pb-4 sm:grid-cols-2 xl:grid-cols-4">
            {CLOCK_RULES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="flex gap-3">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-subtle text-text-muted"><Icon className="size-4" aria-hidden /></span>
                <span className="flex flex-col gap-0.5">
                  <span className="text-ui font-semibold">{title}</span>
                  <span className="text-xs leading-relaxed text-text-muted">{text}</span>
                </span>
              </div>
            ))}
          </div>
        </Panel>
      </div>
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
    <SideForm title={priority.name} subtitle="Minutes, counted from when the clock last started" saving={update.isPending} submitLabel="Save changes" onSubmit={save} onClose={onClose}>
      {FIELDS.map((f) => (
        <SideField key={f.key} label={f.label} htmlFor={`priority-${f.key}`}>
          <Input id={`priority-${f.key}`} type="number" min={1} value={draft[f.key]} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} className="h-9" />
          <span className="text-xs text-text-muted">{f.measures}{parsed(f.key) >= 1 ? `: ${formatMinutes(parsed(f.key))}` : ''}</span>
        </SideField>
      ))}
    </SideForm>
  );
}
