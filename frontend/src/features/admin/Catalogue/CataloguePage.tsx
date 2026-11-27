import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SetupPage, type SetupChip } from '@/components/shared/data/SetupPage';
import type { FigureColumn } from '@/components/shared/data/FigureTable';
import { SideField, SideForm } from '@/components/shared/forms/SideForm';
import { ActiveSwitch } from '@/components/shared/forms/ActiveSwitch';
import { ConfirmDialog } from '@/components/shared/feedback/ConfirmDialog';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { createServiceItem, createTrade, deleteServiceItem, deleteTrade, updateServiceItem, updateTrade } from '@/lib/api/catalogue';
import { useTrades } from '@/hooks/useCatalogue';
import { useSetupEdit } from '@/hooks/useSetupEdit';
import { handleDRFError } from '@/utils/handleDRFError';
import type { ServiceItem, Trade } from '@/types';

/** A fault reportable under a trade, or a trade itself, which the Trades chip lists. */
type Row = { kind: 'item'; id: number; item: ServiceItem; trade: Trade } | { kind: 'trade'; id: number; trade: Trade };

const status = (active: boolean) => (active ? <span className="font-semibold text-tone-green">Active</span> : <span className="text-text-muted">Retired</span>);

const COLUMNS: FigureColumn<Row>[] = [
  { header: 'Name', track: 'minmax(0,1.6fr)', cell: (r) => <span className="block truncate font-semibold">{r.kind === 'item' ? r.item.name : r.trade.name}</span> },
  {
    header: 'Trade', track: 'minmax(0,1fr)', cell: (r) => (r.kind === 'item'
      ? <TradeBadge code={r.trade.code} name={r.trade.name} />
      : <span className="text-text-muted">{r.trade.items?.length ?? 0} items · code {r.trade.code}</span>),
  },
  { header: 'Status', track: '100px', cell: (r) => status(r.kind === 'item' ? r.item.is_active : r.trade.is_active) },
];

/**
 * The service catalogue (A3's pattern): the faults a requester can report,
 * each under the trade it routes to, and the trades under their own chip.
 * Retiring takes one out of the catalogue; deleting works only for one never
 * raised against, since a ticket keeps its service item.
 */
export default function CataloguePage() {
  const { trades, loading, invalidate } = useTrades();
  const { kind } = useSetupEdit();
  const rows: Row[] | null = loading ? null : [
    ...trades.flatMap((trade) => (trade.items ?? []).map((item) => ({ kind: 'item' as const, id: item.id, item, trade }))),
    // A trade's id is below zero, so it never meets an item's in the address.
    ...trades.map((trade) => ({ kind: 'trade' as const, id: -trade.id, trade })),
  ];
  const chips: SetupChip<Row>[] = [
    { key: 'all', label: 'All items', match: (r) => r.kind === 'item' },
    ...trades.map((t) => ({ key: `trade:${t.id}`, label: t.name, match: (r: Row) => r.kind === 'item' && r.trade.id === t.id })),
    { key: 'trades', label: 'Trades', match: (r) => r.kind === 'trade' },
    { key: 'retired', label: 'Retired', match: (r) => !(r.kind === 'item' ? r.item.is_active : r.trade.is_active) },
  ];
  return (
    <SetupPage
      label="Service catalogue"
      rows={rows}
      rowKey={(r) => r.id}
      chips={chips}
      search={{ label: 'Search the catalogue', placeholder: 'Search items or trades', text: (r) => (r.kind === 'item' ? `${r.item.name} ${r.trade.name}` : r.trade.name) }}
      columns={COLUMNS}
      empty={{ title: 'Nothing in the catalogue', body: 'Trades and the faults under them show here.' }}
      form={(row, close) => (row?.kind === 'trade' || (!row && kind === 'trade')
        ? <TradeForm trade={row?.kind === 'trade' ? row.trade : null} onSaved={invalidate} onClose={close} />
        : <ItemForm item={row?.kind === 'item' ? row.item : null} trades={trades} onSaved={invalidate} onClose={close} />)}
    />
  );
}

/** Delete, behind its confirm; refused for one ever raised against. */
function useDelete(name: string, run: () => Promise<unknown>, after: () => void) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const button = <Button type="button" variant="ghost" className="text-tone-red" onClick={() => setConfirming(true)}>Delete</Button>;
  const dialog = (
    <ConfirmDialog open={confirming} onOpenChange={setConfirming} title={`Delete ${name}?`}
      description="Only something never raised against can be deleted; retire it otherwise." confirmLabel="Delete" variant="destructive" loading={busy}
      onConfirm={async () => {
        setBusy(true);
        try {
          await run();
          toast.success(`${name} deleted`);
          after();
        } catch (error) {
          handleDRFError(error, { fallbackMessage: 'It could not be deleted. Retire it instead.' });
        } finally {
          setBusy(false);
          setConfirming(false);
        }
      }} />
  );
  return { button, dialog };
}

function ItemForm({ item, trades, onSaved, onClose }: { item: ServiceItem | null; trades: Trade[]; onSaved: () => void; onClose: () => void }) {
  const [name, setName] = useState(item?.name ?? '');
  const [trade, setTrade] = useState(item ? String(item.trade) : '');
  const [active, setActive] = useState(item?.is_active ?? true);
  const [saving, setSaving] = useState(false);
  const done = () => { onSaved(); onClose(); };
  const del = useDelete(item?.name ?? '', () => deleteServiceItem(item!.id), done);

  async function save() {
    if (!name.trim() || !trade) return toast.error('An item needs a name and a trade');
    setSaving(true);
    try {
      const payload = { name: name.trim(), trade: Number(trade), is_active: active };
      if (item) await updateServiceItem(item.id, payload);
      else await createServiceItem(payload);
      toast.success(item ? 'Saved' : `${name.trim()} added`);
      done();
    } catch (error) {
      handleDRFError(error, { fallbackMessage: 'The item could not be saved' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <SideForm title={item?.name ?? 'New item'} saving={saving} submitLabel={item ? 'Save changes' : 'Add item'} aside={item && del.button} onSubmit={save} onClose={onClose}>
      <SideField label="Trade" htmlFor="item-trade">
        <Select value={trade} onValueChange={setTrade}>
          <SelectTrigger id="item-trade" className="h-9 w-full"><SelectValue placeholder="Pick a trade" /></SelectTrigger>
          <SelectContent>{trades.map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>)}</SelectContent>
        </Select>
      </SideField>
      <SideField label="Name" htmlFor="item-name"><Input id="item-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Leaking tap or pipe" className="h-9" /></SideField>
      <ActiveSwitch value={active} onChange={setActive} help="Turn off to retire it: requesters stop seeing it, and jobs raised against it keep it." />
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
    if (!name.trim() || !code.trim()) return toast.error('A trade needs a name and a code');
    setSaving(true);
    try {
      const payload = { name: name.trim(), code: code.trim().toUpperCase(), is_active: active };
      if (trade) await updateTrade(trade.id, payload);
      else await createTrade(payload);
      toast.success(trade ? 'Saved' : `${name.trim()} added`);
      done();
    } catch (error) {
      handleDRFError(error, { fallbackMessage: 'The trade could not be saved' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <SideForm title={trade?.name ?? 'New trade'} saving={saving} submitLabel={trade ? 'Save changes' : 'Add trade'} aside={trade && del.button} onSubmit={save} onClose={onClose}>
      <SideField label="Name" htmlFor="trade-name"><Input id="trade-name" value={name} onChange={(e) => setName(e.target.value)} className="h-9" /></SideField>
      <SideField label="Code" htmlFor="trade-code"><Input id="trade-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. PLUMB" className="h-9" /></SideField>
      <ActiveSwitch value={active} onChange={setActive} help="Turn off to retire it and every item under it from the catalogue." />
      {trade && del.dialog}
    </SideForm>
  );
}
