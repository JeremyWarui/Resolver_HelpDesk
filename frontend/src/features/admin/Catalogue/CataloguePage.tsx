import { useState } from 'react';
import { plural } from '@/utils/format';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SetupPage, type SetupChip } from '@/components/shared/data/SetupPage';
import type { FigureColumn } from '@/components/shared/data/FigureTable';
import { SideField, SideForm } from '@/components/shared/forms/SideForm';
import { FIELD } from '@/components/shared/forms/field';
import { ActiveSwitch } from '@/components/shared/forms/ActiveSwitch';
import { ConfirmDialog } from '@/components/shared/feedback/ConfirmDialog';
import { Pill } from '@/components/shared/ticket/Pill';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { createServiceItem, createTrade, deleteServiceItem, deleteTrade, updateServiceItem, updateTrade } from '@/lib/api/catalogue';
import { useTrades } from '@/hooks/useCatalogue';
import { usePriorities } from '@/hooks/usePriorities';
import { useSetupEdit } from '@/hooks/useSetupEdit';
import { cn } from '@/lib/utils';
import { formatMinutes } from '@/utils/date';
import { handleDRFError } from '@/utils/handleDRFError';
import type { Priority, ServiceItem, Trade } from '@/types';

/** An issue a requester can report under a kind of work, or a kind of work itself, which its own chip lists. */
type Row = { kind: 'item'; id: number; item: ServiceItem; trade: Trade } | { kind: 'trade'; id: number; trade: Trade };


/** The priority a new job on an issue opens at: its own default, else the lowest. */
function opensAt(item: ServiceItem, priorities: Priority[]): Priority | undefined {
  const lowest = [...priorities].sort((a, b) => a.rank - b.rank)[0];
  return priorities.find((p) => p.id === item.default_priority) ?? lowest;
}

/** "5 kinds of work · 39 issues requesters can pick": what the request sheet offers now. */
export function CatalogueLine() {
  const { trades } = useTrades();
  const live = trades.filter((t) => t.is_active);
  const issues = live.reduce((n, t) => n + (t.items ?? []).filter((i) => i.is_active).length, 0);
  return <>{plural(live.length, 'kind')} of work · {plural(issues, 'issue')} requesters can pick</>;
}

/**
 * The Service Catalogue (N3): a chip per kind of work, its issues with the
 * priority a new job opens at, the target that sets, and how often it was
 * used this year; each issue edited in the side form. Retiring takes one out
 * of New request; deleting works only for one no job has used.
 */
export default function CataloguePage() {
  const { trades, loading, invalidate } = useTrades();
  const { priorities } = usePriorities();
  const { kind } = useSetupEdit();
  const rows: Row[] | null = loading ? null : [
    ...trades.flatMap((trade) => (trade.items ?? []).map((item) => ({ kind: 'item' as const, id: item.id, item, trade }))),
    // A kind of work's id is below zero, so it never meets an issue's in the address.
    ...trades.map((trade) => ({ kind: 'trade' as const, id: -trade.id, trade })),
  ];
  const chips: SetupChip<Row>[] = [
    ...trades.map((t) => ({ key: `trade:${t.id}`, label: <TradeChip trade={t} />, match: (r: Row) => r.kind === 'item' && r.trade.id === t.id })),
    { key: 'trades', label: 'Kinds of work', match: (r) => r.kind === 'trade' },
  ];

  const columns: FigureColumn<Row>[] = [
    { header: 'Issue', track: 'minmax(0,1.6fr)', cell: (r) => <span className="block truncate font-medium">{r.kind === 'item' ? r.item.name : r.trade.name}</span> },
    {
      header: 'Default priority', track: '130px',
      cell: (r) => (r.kind === 'item' ? <Pill priority={opensAt(r.item, priorities)} /> : <span className="text-text-muted">{plural(r.trade.items?.length ?? 0, 'issue')}</span>),
    },
    {
      header: 'Target', track: '120px',
      cell: (r) => {
        const p = r.kind === 'item' ? opensAt(r.item, priorities) : undefined;
        return <span className="text-text-muted">{p ? formatMinutes(p.resolution_minutes) : `code ${r.trade.code}`}</span>;
      },
    },
    { header: 'Jobs this year', track: '110px', right: true, cell: (r) => (r.kind === 'item' ? r.item.jobs_this_year : '') },
    {
      header: 'Active', track: '80px',
      cell: (r) => ((r.kind === 'item' ? r.item.is_active : r.trade.is_active)
        ? <span className="font-semibold text-tone-green">On</span>
        : <span className="text-text-muted">Off</span>),
    },
  ];

  return (
    <SetupPage
      label="Service catalogue"
      rows={rows}
      rowKey={(r) => r.id}
      chips={chips}
      search={{ label: 'Search the catalogue', placeholder: 'Search issues', text: (r) => (r.kind === 'item' ? `${r.item.name} ${r.item.hint}` : r.trade.name) }}
      columns={columns}
      empty={{ title: 'Nothing here', body: 'Issues requesters can pick show here under their kind of work.' }}
      form={(row, close) => (row?.kind === 'trade' || (!row && kind === 'trade')
        ? <TradeForm trade={row?.kind === 'trade' ? row.trade : null} onSaved={invalidate} onClose={close} />
        : <ItemForm item={row?.kind === 'item' ? row.item : null} trades={trades} priorities={priorities} onSaved={invalidate} onClose={close} />)}
    />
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

function ItemForm({ item, trades, priorities, onSaved, onClose }: {
  item: ServiceItem | null;
  trades: Trade[];
  priorities: Priority[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(item?.name ?? '');
  const [trade, setTrade] = useState(item ? String(item.trade) : '');
  const [priority, setPriority] = useState<number | null>(item ? opensAt(item, priorities)?.id ?? null : null);
  const [hint, setHint] = useState(item?.hint ?? '');
  const [active, setActive] = useState(item?.is_active ?? true);
  const [saving, setSaving] = useState(false);
  const done = () => { onSaved(); onClose(); };
  const del = useDelete(item?.name ?? '', () => deleteServiceItem(item!.id), done);
  const chosen = priorities.find((p) => p.id === priority);
  const tradeName = trades.find((t) => String(t.id) === trade)?.name;

  async function save() {
    if (!name.trim() || !trade) return toast.error('An issue needs a name and a kind of work');
    setSaving(true);
    try {
      const payload = { name: name.trim(), trade: Number(trade), is_active: active, hint: hint.trim(), default_priority: priority };
      if (item) await updateServiceItem(item.id, payload);
      else await createServiceItem(payload);
      toast.success(item ? 'Saved' : `${name.trim()} added`);
      done();
    } catch (error) {
      handleDRFError(error, { fallbackMessage: 'The issue could not be saved' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <SideForm
      title={item?.name ?? 'New issue'}
      subtitle={item ? `${tradeName} · used on ${plural(item.jobs_this_year, 'job')} this year` : 'Requesters pick it in New request'}
      saving={saving} submitLabel={item ? 'Save changes' : 'Add issue'}
      aside={item && item.jobs_total === 0 && del.button} onSubmit={save} onClose={onClose}
    >
      <SideField label="Issue name" htmlFor="item-name"><Input id="item-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Leaking tap or pipe" className={FIELD} /></SideField>
      <SideField label="Kind of work" htmlFor="item-trade">
        <Select value={trade} onValueChange={setTrade}>
          <SelectTrigger id="item-trade" className={cn(FIELD, 'w-full')}><SelectValue placeholder="Pick a kind of work" /></SelectTrigger>
          <SelectContent>{trades.map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>)}</SelectContent>
        </Select>
      </SideField>
      <div className="flex flex-col gap-1.5">
        <span className="text-detail font-semibold">Default priority</span>
        <PriorityChoice priorities={priorities} value={priority} onChange={setPriority} />
        <span className="text-xs text-text-muted">
          {chosen ? `Target ${formatMinutes(chosen.resolution_minutes)}, from SLA Rules. ` : ''}The section head can change a job's priority.
        </span>
      </div>
      <SideField label="Hint for requesters" htmlFor="item-hint"><Input id="item-hint" value={hint} onChange={(e) => setHint(e.target.value)} maxLength={200} placeholder="What it covers, in a requester's words" className={FIELD} /></SideField>
      <ActiveSwitch value={active} onChange={setActive}
        help={item?.jobs_total ? `Turn off to hide it from New request. Its ${plural(item.jobs_total, 'past job')} keep it.` : 'Turn off to hide it from New request.'} />
      {item && del.dialog}
    </SideForm>
  );
}

function TradeForm({ trade, onSaved, onClose }: { trade: Trade | null; onSaved: () => void; onClose: () => void }) {
  const [name, setName] = useState(trade?.name ?? '');
  const [code, setCode] = useState(trade?.code ?? '');
  const [active, setActive] = useState(trade?.is_active ?? true);
  const [saving, setSaving] = useState(false);
  const done = () => { onSaved(); onClose(); };
  const del = useDelete(trade?.name ?? '', () => deleteTrade(trade!.id), done);

  async function save() {
    if (!name.trim() || !code.trim()) return toast.error('A kind of work needs a name and a code');
    setSaving(true);
    try {
      const payload = { name: name.trim(), code: code.trim().toUpperCase(), is_active: active };
      if (trade) await updateTrade(trade.id, payload);
      else await createTrade(payload);
      toast.success(trade ? 'Saved' : `${name.trim()} added`);
      done();
    } catch (error) {
      handleDRFError(error, { fallbackMessage: 'The kind of work could not be saved' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <SideForm title={trade?.name ?? 'New kind of work'} subtitle="Each kind of work is a section with its own technicians" saving={saving}
      submitLabel={trade ? 'Save changes' : 'Add kind of work'} aside={trade && del.button} onSubmit={save} onClose={onClose}>
      <SideField label="Name" htmlFor="trade-name"><Input id="trade-name" value={name} onChange={(e) => setName(e.target.value)} className={FIELD} /></SideField>
      <SideField label="Code" htmlFor="trade-code"><Input id="trade-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. PLUMB" className={FIELD} /></SideField>
      <ActiveSwitch value={active} onChange={setActive} help="Turn off to hide it, and every issue under it, from New request." />
      {trade && del.dialog}
    </SideForm>
  );
}
