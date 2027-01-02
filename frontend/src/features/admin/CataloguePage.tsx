import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popup, PopupActions } from '@/components/layout/Popup';
import { Register } from '@/components/shared/data/Register';
import type { RowColumn } from '@/components/shared/data/RowTable';
import { ChipField, Fields, FormError, PickField, TextField } from '@/components/shared/forms/Field';
import { PriorityOptions } from '@/components/shared/ticket/AssignOptions';
import { CellSelect } from '@/components/shared/ticket/CellSelect';
import { Pill } from '@/components/shared/ticket/Pill';
import { SHOWN_IN, type FacilityTypeValue } from '@/constants/catalogue';
import { joined } from '@/hooks/load';
import { useStanding } from '@/hooks/useAnalytics';
import { useTrades } from '@/hooks/useCatalogue';
import { useDelete } from '@/hooks/useDelete';
import { usePriorities } from '@/hooks/usePriorities';
import { useSave } from '@/hooks/useSave';
import { createServiceItem, deleteServiceItem, importCatalogue, updateServiceItem } from '@/lib/api/catalogue';
import type { CatalogueItem, Priority, ServiceItem, Trade } from '@/types';
import { handleDRFError } from '@/utils/handleDRFError';
import { plural } from '@/utils/format';

/** An issue people can report, with its section and the item it sits under. */
type Row = ServiceItem & { trade: Trade; under: CatalogueItem };

/** Every issue under its section and item, in import order; one under no item is left out. */
function issuesOf(trades: Trade[]): Row[] {
  return trades.flatMap((trade) => {
    const items = new Map((trade.catalogue_items ?? []).map((i) => [i.id, i]));
    return (trade.items ?? [])
      .flatMap((issue) => { const under = items.get(issue.item_id ?? -1); return under ? [{ ...issue, trade, under }] : []; })
      .sort((a, b) => a.under.id - b.under.id || a.id - b.id);
  });
}

/** The priority a new ticket on an issue starts as: its own, else the lowest. */
const startsAs = (issue: ServiceItem | null, priorities: Priority[]) =>
  priorities.find((p) => p.id === issue?.default_priority) ?? [...priorities].sort((a, b) => a.rank - b.rank)[0];

/** "190 issues people can pick in New Ticket". */
export function CatalogueLine() {
  const { trades, loading } = useTrades();
  return <>{loading ? '\u00a0' : `${plural(issuesOf(trades).filter((i) => i.is_active).length, 'issue')} people can pick in New Ticket`}</>;
}

/** The issues people can report. Hiding one takes it out of New Ticket; the tickets on it stay. */
export default function CataloguePage() {
  const { trades, invalidate, ...load } = useTrades();
  const { priorities } = usePriorities();
  const { standing, ...figures } = useStanding('service_item');
  const { save } = useSave();

  const setPriority = async (issue: Row, id: string) => {
    const to = priorities.find((p) => String(p.id) === id)!;
    if (await save(() => updateServiceItem(issue.id, { default_priority: to.id }), { done: `New ${issue.name} tickets start as ${to.name.toLowerCase()}.`, failed: 'The priority was not saved.' })) void invalidate();
  };

  const columns: RowColumn<Row>[] = [
    { header: 'Issue', width: 180, sort: (i) => i.name, phone: 'top left', cell: (i) => i.name },
    { header: 'Item', width: 140, sort: (i) => i.under.name, phone: 'low left', cell: (i) => i.under.name },
    { header: 'Section', width: 104, sort: (i) => i.trade.name, phone: 'low right', cell: (i) => i.trade.name },
    {
      header: 'Starts as', width: 110, sort: (i) => startsAs(i, priorities)?.rank ?? 0,
      cell: (i) => (
        <CellSelect label={`Priority a new ${i.name} ticket starts as`} value={String(startsAs(i, priorities)?.id ?? '')} onPick={(id) => setPriority(i, id)} shown={startsAs(i, priorities)?.name}>
          <PriorityOptions priorities={priorities} />
        </CellSelect>
      ),
    },
    {
      header: 'Shown in', width: 150,
      cell: ({ under: { shown_in: at } }) => (at.length === SHOWN_IN.length ? 'Everywhere' : at.length === 1 ? SHOWN_IN.find((s) => s.code === at[0])?.label : `${at.length} building types`),
    },
    { header: '30 days', width: 84, sort: (i) => standing.get(i.id)?.total ?? 0, cell: (i) => standing.get(i.id)?.total ?? 0 },
    { header: 'Status', width: 92, phone: 'top right', cell: (i) => (i.is_active ? <Pill tone="resolved">Shown</Pill> : <Pill tone="closed">Hidden</Pill>) },
  ];

  return (
    <Register noun="issue" rows={issuesOf(trades)} load={joined(load, figures)} rowKey={(i) => i.id} columns={columns} add="Add issue" extra={<ImportButton onDone={invalidate} />}
      text={(i) => `${i.name} ${i.under.name} ${i.trade.name}`}
      tabs={[
        { key: 'all', label: 'All', keep: () => true },
        ...trades.map((t) => ({ key: t.code.toLowerCase(), label: t.name, keep: (i: Row) => i.trade.id === t.id })),
        { key: 'hidden', label: 'Hidden', keep: (i) => !i.is_active },
      ]}
      filters={[{ key: 'type', label: 'Shown in', options: SHOWN_IN.map((s) => ({ id: s.code, name: s.label })), keep: (i, code) => i.under.shown_in.includes(code as FacilityTypeValue) }]}
      panel={(issue, close) => <IssuePanel issue={issue} trades={trades} priorities={priorities} onSaved={invalidate} onClose={close} />} />
  );
}

/** Brings in the maintenance team's CSV. */
function ImportButton({ onDone }: { onDone: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function upload(chosen: File) {
    setBusy(true);
    try {
      const d = await importCatalogue(chosen);
      const off = d.dropped + d.retired;
      toast.success(`${plural(d.problems_added, 'issue')} added, ${d.problems_updated} changed, ${off} hidden. ${d.problems_matched} already matched.`);
      onDone();
    } catch (error) {
      handleDRFError(error, 'The catalogue could not be imported');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button variant="outline" aria-label="Import CSV" className="max-sm:w-11 max-sm:px-0" disabled={busy} onClick={() => file.current?.click()}><FileText /><span className="max-sm:hidden">Import CSV</span></Button>
      <input ref={file} type="file" accept=".csv,text/csv" hidden aria-label="Catalogue CSV"
        onChange={(e) => { const chosen = e.target.files?.[0]; e.target.value = ''; if (chosen) void upload(chosen); }} />
    </>
  );
}

function IssuePanel({ issue, trades, priorities, onSaved, onClose }: { issue: Row | null; trades: Trade[]; priorities: Priority[]; onSaved: () => void; onClose: () => void }) {
  const { save, busy } = useSave();
  const [name, setName] = useState(issue?.name ?? '');
  const [tradeId, setTradeId] = useState<number | null>(issue?.trade.id ?? null);
  const [itemId, setItemId] = useState<number | null>(issue?.under.id ?? null);
  const [shownIn, setShownIn] = useState<FacilityTypeValue[]>(issue?.under.shown_in ?? []);
  // Null until the admin picks one, so an issue with no priority of its own keeps following the lowest.
  const [priority, setPriority] = useState<number | null>(null);
  const [error, setError] = useState('');
  const items = trades.find((t) => t.id === tradeId)?.catalogue_items ?? [];
  const item = items.find((i) => i.id === itemId);
  const done = () => { onSaved(); onClose(); };
  const del = useDelete({ name: issue?.name ?? '', run: () => deleteServiceItem(issue!.id), failed: 'It was not deleted. Hide it instead.', after: done });

  async function submit() {
    if (!name.trim() || !item) return setError('Write the issue and choose its section and item.');
    if (!shownIn.length) return setError('Choose at least one type of building.');
    const payload = { name: name.trim(), item_id: item.id, default_priority: priority ?? issue?.default_priority ?? null, shown_in: shownIn };
    if (await save(() => (issue ? updateServiceItem(issue.id, payload) : createServiceItem({ ...payload, is_active: true })), { done: issue ? 'Saved.' : `${payload.name} added.`, failed: 'The issue was not saved.' })) done();
  }
  const turn = async () => {
    const on = !issue!.is_active;
    if (await save(() => updateServiceItem(issue!.id, { is_active: on }), { done: `${issue!.name} is ${on ? 'shown' : 'hidden'}.`, failed: 'The issue was not changed.' })) done();
  };

  if (del.confirm) return del.confirm;
  return (
    <Popup title={issue?.name ?? 'Add issue'} sub="What people pick in New Ticket" onClose={onClose} onSubmit={submit}
      footer={<PopupActions onCancel={onClose} submit={issue ? 'Save' : 'Add issue'} busy={busy} left={issue && <>
        <Button type="button" variant="outline" disabled={busy} onClick={turn}>{issue.is_active ? 'Hide it' : 'Show it'}</Button>
        {issue.jobs_total === 0 && del.button}
      </>} />}>
      <Fields>
        <TextField label="Issue" wide value={name} placeholder="Tap dripping" onChange={setName} />
        <PickField label="Section" options={trades} value={tradeId} onChange={(id) => { setTradeId(Number(id)); setItemId(null); }} />
        <PickField label="Item" options={items} value={itemId} disabled={!tradeId} placeholder={tradeId ? 'Choose' : 'Choose the section first'}
          onChange={(id) => { setItemId(Number(id)); setShownIn(items.find((i) => i.id === Number(id))?.shown_in ?? []); }} />
        <PickField label="Starts as" wide options={[...priorities].sort((a, b) => b.rank - a.rank)} value={priority ?? startsAs(issue, priorities)?.id ?? null} onChange={(id) => setPriority(Number(id))} />
        <ChipField label="Shown in" options={SHOWN_IN.map((s) => ({ id: s.code, name: s.label }))} chosen={shownIn} onChange={setShownIn} />
      </Fields>
      {item && <p className="text-sm text-text-muted">Shown in is the same for every issue of {item.name}.</p>}
      <FormError>{error}</FormError>
    </Popup>
  );
}
