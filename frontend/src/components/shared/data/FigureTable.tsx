import { Fragment, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { cn } from '@/lib/utils';

export interface FigureColumn<T> {
  header: string;
  /** Its grid track, e.g. "minmax(0,1.2fr)" or "90px". */
  track: string;
  cell: (row: T) => ReactNode;
  /** Figures line up on the right. */
  right?: true;
}

/** Rows under a heading of their own, which folds them away: a catalogue's problems under their item. */
export interface FigureGroups<T> {
  /** The group a row is in; rows of a group sit together, in the order given. */
  of: (row: T) => string;
  /** What the group's heading row says, beside its chevron. */
  head: (name: string, rows: T[]) => ReactNode;
  isOpen: (name: string) => boolean;
  onToggle: (name: string) => void;
}

/**
 * A table of figures: a row per campus, trade, section or technician, its
 * columns given by the page. Rows arrive whole; the server computes them.
 */
export function FigureTable<T>({ label, columns, rows, rowKey, empty, tall = false, onOpen, current, groups }: {
  /** Names the table for screen readers. */
  label: string;
  columns: FigureColumn<T>[];
  rows: T[] | null;
  rowKey: (row: T) => string | number;
  empty: { title: string; body: string };
  /** Rows with a second line, such as a person and their trade. */
  tall?: boolean;
  /** Opens a row, as a setup page opens its form. */
  onOpen?: (row: T) => void;
  /** The row open beside the table, marked. */
  current?: string | number | null;
  groups?: FigureGroups<T>;
}) {
  const grid = { gridTemplateColumns: columns.map((c) => c.track).join(' ') };
  const cell = (c: FigureColumn<T>) => cn('min-w-0', c.right && 'text-right tabular-nums');
  const line = (row: T) => (
    <div key={rowKey(row)} role="row" style={grid} aria-current={rowKey(row) === current || undefined}
      tabIndex={onOpen ? 0 : undefined} onClick={onOpen && (() => onOpen(row))} onKeyDown={onOpen && ((e) => { if (e.key === 'Enter') onOpen(row); })}
      className={cn('box-content grid items-center gap-3 border-t border-divider px-4 text-ui', tall ? 'min-h-13' : 'min-h-11.5',
        onOpen && 'cursor-pointer hover:bg-row-group focus-visible:bg-row-group focus-visible:outline-none',
        rowKey(row) === current && 'bg-row-selected shadow-current hover:bg-row-selected')}>
      {columns.map((c) => <span key={c.header} role="cell" className={cell(c)}>{c.cell(row)}</span>)}
    </div>
  );
  const grouped = groups && rows
    ? rows.reduce<{ name: string; rows: T[] }[]>((acc, row) => {
      const name = groups.of(row);
      const last = acc[acc.length - 1];
      if (last?.name === name) last.rows.push(row);
      else acc.push({ name, rows: [row] });
      return acc;
    }, [])
    : null;
  return (
    <div role="table" aria-label={label}>
      <div role="row" style={grid} className="grid h-9.5 items-center gap-3 px-4 text-xs font-medium text-text-muted">
        {columns.map((c) => <span key={c.header} role="columnheader" className={cell(c)}>{c.header}</span>)}
      </div>
      {rows == null ? (
        <SkeletonRows label="Loading…" className="border-t border-divider" />
      ) : rows.length === 0 ? (
        <div className="border-t border-divider"><EmptyState kind="empty" title={empty.title} body={empty.body} /></div>
      ) : grouped ? grouped.map((g) => {
        const open = groups!.isOpen(g.name);
        const Chevron = open ? ChevronDown : ChevronRight;
        return (
          <Fragment key={g.name}>
            <div role="row" className="box-content flex h-10 border-t border-card-border bg-row-group text-ui hover:bg-subtle has-focus-visible:bg-subtle">
              <span role="rowheader" aria-colspan={columns.length} className="flex min-w-0 flex-1">
                <button type="button" aria-expanded={open} onClick={() => groups!.onToggle(g.name)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-3.5 text-left focus-visible:outline-none">
                  <Chevron className="size-3.5 shrink-0 text-text-muted" aria-hidden />
                  {groups!.head(g.name, g.rows)}
                </button>
              </span>
            </div>
            {open && g.rows.map(line)}
          </Fragment>
        );
      }) : rows.map(line)}
    </div>
  );
}
