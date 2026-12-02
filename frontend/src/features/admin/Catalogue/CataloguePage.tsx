import { useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import { plural } from '@/utils/format';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SetupAdd, SetupPage, type SetupChip } from '@/components/shared/data/SetupPage';
import type { FigureColumn } from '@/components/shared/data/FigureTable';
import { SideField, SideForm } from '@/components/shared/forms/SideForm';
import { FIELD } from '@/components/shared/forms/field';
import { SwitchRow } from '@/components/shared/forms/SwitchRow';
import { ConfirmDialog } from '@/components/shared/feedback/ConfirmDialog';
import { Pill } from '@/components/shared/ticket/Pill';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { Urgent } from '@/components/shared/request/IssuePicker';
import { createServiceItem, deleteServiceItem, importCatalogue, updateServiceItem } from '@/lib/api/catalogue';
import { useTrades } from '@/hooks/useCatalogue';
import { usePriorities } from '@/hooks/usePriorities';
import { cn } from '@/lib/utils';
import { SHOWN_IN, type FacilityTypeValue } from '@/constants/catalogue';
import { formatMinutes } from '@/utils/date';
import { handleDRFError } from '@/utils/handleDRFError';
import type { CatalogueItem, Priority, ServiceItem, Trade } from '@/types';

/** A problem a requester can report, with its kind of work and the item it sits under. */
type Row = { id: number; problem: ServiceItem; trade: Trade; item: CatalogueItem };

/** The priority a new job on a problem opens at: its own default, else the lowest. */
function opensAt(problem: ServiceItem, priorities: Priority[]): Priority | undefined {
  const lowest = [...priorities].sort((a, b) => a.rank - b.rank)[0];
  return priorities.find((p) => p.id === problem.default_priority) ?? lowest;
}

/**
 * Every problem in the catalogue, in its kind of work and item, the items in the order they were imported. The
 * issues from before the catalogue sit under no item; the import retired them, and they stay only for their jobs.
 */
function catalogueRows(trades: Trade[]): Row[] {
  return trades.flatMap((trade) => {
    const items = new Map((trade.catalogue_items ?? []).map((i) => [i.id, i]));
    return (trade.items ?? [])
      .flatMap((problem) => {
        const item = problem.item_id != null ? items.get(problem.item_id) : undefined;
        return item ? [{ id: problem.id, problem, trade, item }] : [];
      })
      .sort((a, b) => a.item.id - b.item.id || a.problem.id - b.problem.id);
  });
}

/** "5 kinds of work · 62 items · 205 problems requesters can pick": what the request sheet offers now. */
export function CatalogueLine() {
  const { trades } = useTrades();
  const live = trades.filter((t) => t.is_active);
  const problems = live.flatMap((t) => (t.items ?? []).filter((i) => i.is_active && i.item_id != null));
  const items = new Set(problems.map((p) => p.item_id)).size;
  return <>{plural(live.length, 'kind')} of work · {plural(items, 'item')} · {plural(problems.length, 'problem')} requesters can pick</>;
}

/**
 * The Service Catalogue (N3): a chip per kind of work and one for the "Other"
 * problems to review each quarter; the problems grouped under their items,
 * each item with where it is shown; a problem edited in the side form. The
 * CSV import brings the catalogue in line with its file; retiring takes a
 * problem out of New Ticket, and deleting works only for one no job has used.
 */
export default function CataloguePage() {
  const { trades, loading, invalidate } = useTrades();
  const { priorities } = usePriorities();
  const rows = loading ? null : catalogueRows(trades);
  const chips: SetupChip<Row>[] = [
    ...trades.map((t) => ({ key: `trade:${t.id}`, label: <TradeChip trade={t} />, match: (r: Row) => r.trade.id === t.id })),
    { key: 'review', label: 'To review', match: (r) => r.problem.asks_description, warn: true },
  ];

  const columns: FigureColumn<Row>[] = [
    {
      header: 'Item and problem', track: 'minmax(0,1.7fr)',
      cell: (r) => <span className="flex min-w-0 items-center gap-1.5 pl-5"><span className="truncate">{r.problem.name}</span>{r.problem.urgent && <Urgent />}</span>,
    },
    { header: 'Default priority', track: '130px', cell: (r) => <Pill priority={opensAt(r.problem, priorities)} /> },
    {
      header: 'Active', track: '70px',
      cell: (r) => (r.problem.is_active ? <span className="font-semibold text-tone-green">On</span> : <span className="text-text-muted">Off</span>),
    },
  ];

  return (
    <SetupPage
      label="Service catalogue"
      rows={rows}
      rowKey={(r) => r.id}
      chips={chips}
      search={{ label: 'Search the catalogue', placeholder: 'Search items or problems', text: (r) => `${r.problem.name} ${r.item.name}` }}
      columns={columns}
      empty={{ title: 'Nothing here', body: 'Problems show here under their item once the catalogue is imported.' }}
      groupBy={{
        of: (r) => String(r.item.id),
        head: (_, group) => {
          const { item } = group[0];
          return (
            <>
              <span className="truncate font-semibold">{item.name}</span>
              <span className="tabular-nums text-text-muted">{group.length}<span className="sr-only"> {group.length === 1 ? 'problem' : 'problems'}</span></span>
              <span className="flex-1" />
              <span className="hidden gap-1 sm:flex">
                {SHOWN_IN.filter((s) => item.shown_in.includes(s.code)).map((s) => (
                  <span key={s.code} className="rounded-full bg-subtle px-1.75 py-px text-micro font-semibold whitespace-nowrap text-text-label">{s.label}</span>
                ))}
              </span>
            </>
          );
        },
      }}
      form={(row, close) => <ProblemForm row={row} trades={trades} priorities={priorities} onSaved={invalidate} onClose={close} />}
    />
  );
}

/** The header's actions: the maintenance team's CSV imported, and a problem added by hand. */
export function CatalogueActions() {
  const { invalidate } = useTrades();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function upload(chosen: File) {
    setBusy(true);
    try {
      const done = await importCatalogue(chosen);
      const changed = done.problems_updated ? `; ${plural(done.problems_updated, 'problem')} changed to match the file` : '';
      const off = [
        done.dropped && `${plural(done.dropped, 'problem')} no longer in it turned off`,
        done.retired && `${plural(done.retired, 'older issue')} turned off`,
      ].filter(Boolean).map((t) => `; ${t}`).join('');
      toast.success(`${plural(done.problems_added, 'problem')} and ${plural(done.items_added, 'item')} added${changed}; ${done.problems_matched} already matched${off}.`);
      invalidate();
    } catch (error) {
      handleDRFError(error, { fallbackMessage: 'The catalogue could not be imported' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="flex gap-2">
      <Button variant="outline" className="h-9 gap-1.5" disabled={busy} onClick={() => file.current?.click()}><FileText className="size-3.75" />Import CSV</Button>
      <input ref={file} type="file" accept=".csv,text/csv" hidden aria-label="Catalogue CSV"
        onChange={(e) => { const chosen = e.target.files?.[0]; e.target.value = ''; if (chosen) void upload(chosen); }} />
      <SetupAdd label="Add problem" />
    </span>
  );
}

/** A kind of work's chip: its name, with its icon while another is chosen. */
function TradeChip({ trade }: { trade: Trade }) {
  return <span className="inline-flex items-center gap-1.5"><TradeBadge code={trade.code} className="[[aria-pressed=true]_&]:hidden" />{trade.name}</span>;
}

/** Delete, behind its confirm; refused for one any job has used. */
function useDelete(name: string, run: () => Promise<unknown>, after: () => void) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const button = <Button type="button" variant="ghost" className="text-tone-red" onClick={() => setConfirming(true)}>Delete</Button>;
  const dialog = (
    <ConfirmDialog open={confirming} onOpenChange={setConfirming} title={`Delete ${name}?`}
      description="Only something no job has used can be deleted; turn it off otherwise." confirmLabel="Delete" variant="destructive" loading={busy}
      onConfirm={async () => {
        setBusy(true);
        try {
          await run();
          toast.success(`${name} deleted`);
          after();
        } catch (error) {
          handleDRFError(error, { fallbackMessage: 'It could not be deleted. Turn it off instead.' });
        } finally {
          setBusy(false);
          setConfirming(false);
        }
      }} />
  );
  return { button, dialog };
}

/** Low, Medium, High, Critical side by side: one press sets the priority a new job opens at. */
function PriorityChoice({ priorities, value, onChange }: { priorities: Priority[]; value: number | null; onChange: (id: number) => void }) {
  return (
    <div role="radiogroup" aria-label="Default priority" className="flex gap-0.5 rounded-lg bg-subtle p-0.75">
      {[...priorities].sort((a, b) => a.rank - b.rank).map((p) => (
        <button key={p.id} type="button" role="radio" aria-checked={value === p.id} onClick={() => onChange(p.id)}
          className={cn('flex-1 rounded-md py-1.5 text-ui font-semibold', value === p.id ? 'bg-card shadow-card' : 'text-text-muted hover:text-text')}>
          {p.name}
        </button>
      ))}
    </div>
  );
}

function ProblemForm({ row, trades, priorities, onSaved, onClose }: {
  row: Row | null;
  trades: Trade[];
  priorities: Priority[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const problem = row?.problem ?? null;
  const [tradeId, setTradeId] = useState(row ? String(row.trade.id) : '');
  const [itemId, setItemId] = useState(row?.item ? String(row.item.id) : '');
  const [name, setName] = useState(problem?.name ?? '');
  const [shownIn, setShownIn] = useState<FacilityTypeValue[]>(row?.item?.shown_in ?? []);
  // Until the admin presses one, the form shows the priority a job opens at and saves the problem's own, which
  // stays null ("the lowest") on a problem that sets none, so it follows SLA Rules.
  const [pressed, setPriority] = useState<number | null>(null);
  const lowest = [...priorities].sort((a, b) => a.rank - b.rank)[0];
  const priority = pressed ?? (problem ? opensAt(problem, priorities)?.id : lowest?.id) ?? null;
  const [urgent, setUrgent] = useState(problem?.urgent ?? false);
  const [active, setActive] = useState(problem?.is_active ?? true);
  const [saving, setSaving] = useState(false);
  const done = () => { onSaved(); onClose(); };
  const del = useDelete(problem?.name ?? '', () => deleteServiceItem(problem!.id), done);
  const trade = trades.find((t) => String(t.id) === tradeId);
  const items = trade?.catalogue_items ?? [];
  const item = items.find((i) => String(i.id) === itemId);
  const chosen = priorities.find((p) => p.id === priority);
  const pickItem = (id: string) => {
    setItemId(id);
    setShownIn(items.find((i) => String(i.id) === id)?.shown_in ?? []);
  };

  async function save() {
    if (!name.trim() || !trade || !item) return toast.error('A problem needs a kind of work, an item and a name');
    if (!shownIn.length) return toast.error('Pick at least one place the item is shown in');
    setSaving(true);
    try {
      const payload = {
        name: name.trim(), item_id: item.id, is_active: active, urgent,
        default_priority: pressed ?? problem?.default_priority ?? null,
        ...([...shownIn].sort().join() !== [...item.shown_in].sort().join() && { shown_in: shownIn }),
      };
      if (problem) await updateServiceItem(problem.id, payload);
      else await createServiceItem(payload);
      toast.success(problem ? 'Saved' : `${name.trim()} added`);
      done();
    } catch (error) {
      handleDRFError(error, { fallbackMessage: 'The problem could not be saved' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <SideForm
      title={problem?.name ?? 'New problem'}
      subtitle={problem ? [row!.trade.name, row!.item?.name].filter(Boolean).join(' · ') : 'Requesters pick it in New Ticket'}
      saving={saving} submitLabel={problem ? 'Save changes' : 'Add problem'}
      aside={problem && problem.jobs_total === 0 && del.button} onSubmit={save} onClose={onClose}
    >
      <SideField label="Item" htmlFor="problem-item">
        <Select value={itemId} onValueChange={pickItem}>
          <SelectTrigger id="problem-item" disabled={!trade} className={cn(FIELD, 'w-full')}><SelectValue placeholder={trade ? 'Pick an item' : 'Pick the kind of work first'} /></SelectTrigger>
          <SelectContent>{items.map((i) => <SelectItem key={i.id} value={String(i.id)}>{i.name}</SelectItem>)}</SelectContent>
        </Select>
        {item && name.trim() && <span className="text-xs leading-tight text-text-muted">Requesters see the item after the problem: {name.trim()} · {item.name}</span>}
      </SideField>
      <SideField label="Problem" htmlFor="problem-name"><Input id="problem-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Tap dripping" className={FIELD} /></SideField>
      <SideField label="Kind of work" htmlFor="problem-trade">
        <Select value={tradeId} onValueChange={(v) => { setTradeId(v); pickItem(''); }}>
          <SelectTrigger id="problem-trade" className={cn(FIELD, 'w-full')}><SelectValue placeholder="Pick a kind of work" /></SelectTrigger>
          <SelectContent>{trades.map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>)}</SelectContent>
        </Select>
      </SideField>
      <div className="flex flex-col gap-1.5">
        <span className="text-detail font-semibold">Shown in</span>
        <div role="group" aria-label="Shown in" className="flex flex-wrap gap-1.5">
          {SHOWN_IN.map((s) => {
            const on = shownIn.includes(s.code);
            return (
              <button key={s.code} type="button" aria-pressed={on} disabled={!item}
                onClick={() => setShownIn(on ? shownIn.filter((c) => c !== s.code) : [...shownIn, s.code])}
                className={cn('h-8 rounded-full border px-3 text-ui font-semibold', on ? 'border-dark bg-dark text-white' : 'border-chip-border bg-page text-text-body hover:bg-subtle')}>
                {s.label}
              </button>
            );
          })}
        </div>
        <span className="text-xs leading-tight text-text-muted">Set for the whole item. Requesters only see it at these facility types.</span>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-detail font-semibold">Default priority</span>
        <PriorityChoice priorities={priorities} value={priority} onChange={setPriority} />
        <span className="text-xs leading-tight text-text-muted">
          {chosen ? `Target ${formatMinutes(chosen.resolution_minutes)}, from SLA Rules. ` : ''}The section head can still change it.
        </span>
      </div>
      <SwitchRow label="Urgent" value={urgent} onChange={setUrgent} help="Marks the job Urgent and tells the section head at once." />
      <SwitchRow value={active} onChange={setActive} help="Turn off to hide it from New Ticket. Past jobs keep it." />
      {problem && del.dialog}
    </SideForm>
  );
}
