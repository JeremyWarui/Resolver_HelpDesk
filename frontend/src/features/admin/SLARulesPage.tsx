import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { PageBody } from '@/components/layout/PageHeader';
import { Popup, PopupActions } from '@/components/layout/Popup';
import { FigureTable, type FigureColumn } from '@/components/shared/data/FigureTable';
import { Panel } from '@/components/shared/data/Panel';
import { LoadFailed } from '@/components/shared/feedback/EmptyState';
import { Fields, FormError, TextField } from '@/components/shared/forms/Field';
import { joined } from '@/hooks/load';
import { useStanding } from '@/hooks/useAnalytics';
import { usePriorities, useUpdatePriority } from '@/hooks/usePriorities';
import { useSave } from '@/hooks/useSave';
import type { Priority } from '@/types';
import { inWords } from '@/utils/date';
import { roundPct } from '@/utils/format';
import EscalationCheck from './EscalationCheck';

/** A priority's four times, in minutes from when the ticket was raised or reopened. */
const TIMES = [
  ['response_minutes', 'Assign within'],
  ['resolution_minutes', 'Resolve within'],
  ['escalate_to_hos_minutes', 'Goes to the HOS after'],
  ['escalate_to_hod_minutes', 'Goes to the HOD after'],
] as const;
type Time = (typeof TIMES)[number][0];

/** How fast each priority must be assigned and resolved, when it climbs, and whether the check that moves it is running. */
export default function SLARulesPage() {
  const { priorities, ...load } = usePriorities();
  const { standing, ...figures } = useStanding('priority');
  const all = joined(load, figures);
  const [changing, setChanging] = useState<Priority | null>(null);
  const columns: FigureColumn<Priority>[] = [
    { header: 'Priority', cell: (p) => p.name },
    ...TIMES.filter(([key]) => key !== 'escalate_to_hos_minutes').map(([key, label]) => ({ header: label.replace('Goes to', 'To'), cell: (p: Priority) => inWords(p[key]) })),
    { header: 'On time, 30 days', cell: (p) => roundPct(standing.get(p.id)?.resolution_sla_pct) },
    { header: 'Change', hideHeader: true, cell: (p) => <Button size="sm" variant="outline" aria-label={`Change ${p.name}`} onClick={() => setChanging(p)}>Change</Button> },
  ];
  return (
    <PageBody>
      <Panel title="Times for every campus">
        {all.failed ? <LoadFailed title="Could not load the times" retry={all.retry} /> : <FigureTable label="Priorities" columns={columns} rows={[...priorities].sort((a, b) => b.rank - a.rank)} rowKey={(p) => p.id} empty="Loading…" />}
      </Panel>
      <EscalationCheck />
      {changing && <PriorityPanel priority={changing} onClose={() => setChanging(null)} />}
    </PageBody>
  );
}

/** One priority's times, typed in minutes and said back in words. */
function PriorityPanel({ priority, onClose }: { priority: Priority; onClose: () => void }) {
  const update = useUpdatePriority();
  const { save, busy } = useSave();
  const [draft, setDraft] = useState(() => Object.fromEntries(TIMES.map(([key]) => [key, String(priority[key])])) as Record<Time, string>);
  const [error, setError] = useState('');

  async function submit() {
    const changes = Object.fromEntries(TIMES.map(([key]) => [key, Number(draft[key])])) as Record<Time, number>;
    if (!Object.values(changes).every((m) => Number.isInteger(m) && m > 0)) return setError('Each time is a whole number of minutes.');
    if (await save(() => update.mutateAsync({ id: priority.id, changes }), { done: `${priority.name} priority saved.`, failed: 'The times were not saved.' })) onClose();
  }
  return (
    <Popup title={`${priority.name} priority`} sub="New times apply to tickets raised from now on" onClose={onClose} onSubmit={submit} footer={<PopupActions onCancel={onClose} submit="Save" busy={busy} />}>
      <Fields>
        {TIMES.map(([key, label]) => (
          <TextField key={key} label={`${label}, in minutes`} type="number" min={1} value={draft[key]} help={Number(draft[key]) > 0 ? inWords(Number(draft[key])) : ' '}
            onChange={(v) => { setDraft((was) => ({ ...was, [key]: v })); setError(''); }} />
        ))}
      </Fields>
      <FormError>{error}</FormError>
    </Popup>
  );
}
