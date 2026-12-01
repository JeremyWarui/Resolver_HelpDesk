import { Fragment, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { SearchBox } from '@/components/shared/data/SearchBox';
import { Button } from '@/components/ui/button';
import { FilterPills } from '@/components/shared/data/FilterPills';
import { FigureTable, type FigureColumn, type FigureGroups } from '@/components/shared/data/FigureTable';
import { useSetupEdit } from '@/hooks/useSetupEdit';

export interface SetupChip<T> {
  key: string;
  label: ReactNode;
  /** Which rows the chip keeps; a chip keeping every row has none. */
  match?: (row: T) => boolean;
  warn?: true;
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
export function SetupPage<T>({ label, rows, rowKey, chips, search, columns, empty, form, groupBy }: {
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
  /** Rows under folding headings: the first group and the open record's start open, and every one while searching. */
  groupBy?: Pick<FigureGroups<T>, 'of' | 'head'>;
}) {
  const [toggled, setToggled] = useState<{ q: string; open: Record<string, boolean> }>({ q: '', open: {} });
  const [picked, setChip] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const { editing, open, close } = useSetupEdit();
  const row = typeof editing === 'number' ? (rows ?? []).find((r) => rowKey(r) === editing) ?? null : null;
  // Chips built from loaded data arrive after the first render, so until one is picked the first that holds the
  // open record leads, else the first.
  const chip = picked != null && chips.some((c) => c.key === picked)
    ? picked
    : (row && chips.find((c) => !c.match || c.match(row)))?.key ?? chips[0]?.key ?? 'all';

  const found = (rows ?? []).filter((r) => !q.trim() || search.text(r).toLowerCase().includes(q.trim().toLowerCase()));
  const keep = chips.find((c) => c.key === chip)?.match;
  const shown = rows == null ? null : keep ? found.filter(keep) : found;
  const firstGroup = groupBy && shown?.length ? groupBy.of(shown[0]) : null;
  // A fold holds only under the search it was made in: a new search opens every group again.
  const folds = toggled.q === q.trim() ? toggled.open : {};
  const opensAs = (name: string) => !!q.trim() || name === firstGroup || (row != null && groupBy!.of(row) === name);
  // A record opened keeps its chip and its group open once its form closes, as a click on them would.
  const [held, setHeld] = useState<number | null>(null);
  if (row && held !== rowKey(row)) {
    setHeld(rowKey(row));
    if (picked == null) setChip(chip);
    if (groupBy && folds[groupBy.of(row)] == null) setToggled({ q: q.trim(), open: { ...folds, [groupBy.of(row)]: true } });
  }
  const groups: FigureGroups<T> | undefined = groupBy && {
    ...groupBy,
    isOpen: (name) => folds[name] ?? opensAs(name),
    onToggle: (name) => setToggled({ q: q.trim(), open: { ...folds, [name]: !(folds[name] ?? opensAs(name)) } }),
  };

  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <FilterPills
          pills={chips.map((c) => ({ key: c.key, label: c.label, warn: c.warn, count: rows ? (c.match ? found.filter(c.match).length : found.length) : undefined }))}
          active={chip}
          onChange={setChip}
        />
        <span className="flex-1" />
        <SearchBox label={search.label} placeholder={search.placeholder} value={q} onChange={setQ} />
      </div>
      <div className="overflow-hidden rounded-lg border border-card-border bg-card shadow-card">
        <FigureTable label={label} columns={columns} rows={shown} rowKey={rowKey} empty={empty}
          onOpen={form ? (r: T) => open(rowKey(r)) : undefined} current={typeof editing === 'number' ? editing : null} groups={groups} />
      </div>
      {form && (editing === 'new' || row) && <Fragment key={String(editing)}>{form(row, close)}</Fragment>}
    </div>
  );
}
