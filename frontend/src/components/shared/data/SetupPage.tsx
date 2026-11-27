import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FilterPills } from '@/components/shared/data/FilterPills';
import { FigureTable, type FigureColumn } from '@/components/shared/data/FigureTable';

export interface SetupChip<T> {
  key: string;
  label: string;
  /** Which rows the chip keeps; the first chip, keeping all, has none. */
  match?: (row: T) => boolean;
}

/** The row open in the side form, held in the address: `?edit=<id>`, or `?edit=new` for a new one. */
export function useSetupEdit() {
  const [params, setParams] = useSearchParams();
  const edit = params.get('edit');
  const set = (value: string | null) => setParams((p) => {
    if (value == null) p.delete('edit');
    else p.set('edit', value);
    return p;
  });
  return {
    editing: edit === 'new' ? 'new' as const : Number(edit) || null,
    open: (id: number | 'new') => set(String(id)),
    close: () => set(null),
  };
}

/** A setup page's Add button, for the page header. */
export function SetupAdd({ label }: { label: string }) {
  const { open } = useSetupEdit();
  return <Button className="h-9 gap-1.5" onClick={() => open('new')}><Plus className="size-3.75" />{label}</Button>;
}

/**
 * Every setup page (A3): chips that narrow the register, a search, a row per
 * record, and the record's form in a side panel. The page passes its columns,
 * chips and form; the register is loaded whole, so chips count and narrow it
 * where it is.
 */
export function SetupPage<T>({ label, rows, rowKey, chips, search, columns, empty, form }: {
  /** Names the table for screen readers. */
  label: string;
  rows: T[] | null;
  rowKey: (row: T) => number;
  chips: SetupChip<T>[];
  search: { label: string; placeholder: string; text: (row: T) => string };
  columns: FigureColumn<T>[];
  empty: { title: string; body: string };
  /** The side form for a record, or for a new one when `row` is null. */
  form: (row: T | null, close: () => void) => ReactNode;
}) {
  const [chip, setChip] = useState(chips[0]?.key ?? 'all');
  const [q, setQ] = useState('');
  const { editing, open, close } = useSetupEdit();

  const found = (rows ?? []).filter((r) => !q.trim() || search.text(r).toLowerCase().includes(q.trim().toLowerCase()));
  const keep = chips.find((c) => c.key === chip)?.match;
  const shown = rows == null ? null : keep ? found.filter(keep) : found;
  const row = typeof editing === 'number' ? (rows ?? []).find((r) => rowKey(r) === editing) ?? null : null;

  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <FilterPills
          pills={chips.map((c) => ({ key: c.key, label: c.label, count: rows ? (c.match ? found.filter(c.match).length : found.length) : undefined }))}
          active={chip}
          onChange={setChip}
        />
        <span className="flex-1" />
        <label className="relative w-65">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.75 text-text-muted" aria-hidden />
          <input type="search" aria-label={search.label} placeholder={search.placeholder} value={q} onChange={(e) => setQ(e.target.value)}
            className="h-9 w-full rounded-lg border border-control-border bg-card pr-3 pl-8 text-ui outline-none placeholder:text-text-muted focus:border-ring focus:ring-3 focus:ring-ring/50" />
        </label>
      </div>
      <div className="overflow-hidden rounded-lg border border-card-border bg-card shadow-card">
        <FigureTable label={label} columns={columns} rows={shown} rowKey={rowKey} empty={empty}
          onOpen={(r) => open(rowKey(r))} current={typeof editing === 'number' ? editing : null} />
      </div>
      {(editing === 'new' || row) && form(row, close)}
    </div>
  );
}
