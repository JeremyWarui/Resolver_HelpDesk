import { useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { SearchBox } from '@/components/shared/data/SearchBox';
import { Button } from '@/components/ui/button';
import { FilterPills } from '@/components/shared/data/FilterPills';
import { FigureTable, type FigureColumn } from '@/components/shared/data/FigureTable';
import { useSetupEdit } from '@/hooks/useSetupEdit';

export interface SetupChip<T> {
  key: string;
  label: ReactNode;
  /** Which rows the chip keeps; the first chip, keeping all, has none. */
  match?: (row: T) => boolean;
}

/** A setup page's Add button, for the page header. */
export function SetupAdd({ label, kind, quiet = false }: { label: string; kind?: string; quiet?: boolean }) {
  const { open } = useSetupEdit();
  return <Button variant={quiet ? 'outline' : 'default'} className="h-9 gap-1.5" onClick={() => open('new', kind)}><Plus className="size-3.75" />{label}</Button>;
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
  /** The side form for a record, or for a new one when `row` is null; none for a role that only reads. */
  form?: (row: T | null, close: () => void) => ReactNode;
}) {
  const [picked, setChip] = useState<string | null>(null);
  // Chips built from loaded data arrive after the first render, so until one is picked the first leads.
  const chip = picked != null && chips.some((c) => c.key === picked) ? picked : chips[0]?.key ?? 'all';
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
        <SearchBox label={search.label} placeholder={search.placeholder} value={q} onChange={setQ} />
      </div>
      <div className="overflow-hidden rounded-lg border border-card-border bg-card shadow-card">
        <FigureTable label={label} columns={columns} rows={shown} rowKey={rowKey} empty={empty}
          onOpen={form ? (r: T) => open(rowKey(r)) : undefined} current={typeof editing === 'number' ? editing : null} />
      </div>
      {form && (editing === 'new' || row) && form(row, close)}
    </div>
  );
}
