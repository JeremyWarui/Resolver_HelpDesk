import type { ReactNode } from 'react';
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

/**
 * A table of figures: a row per campus, trade, section or technician, its
 * columns given by the page. Rows arrive whole; the server computes them.
 */
export function FigureTable<T>({ label, columns, rows, rowKey, empty, tall = false }: {
  /** Names the table for screen readers. */
  label: string;
  columns: FigureColumn<T>[];
  rows: T[] | null;
  rowKey: (row: T) => string | number;
  empty: { title: string; body: string };
  /** Rows with a second line, such as a person and their trade. */
  tall?: boolean;
}) {
  const grid = { gridTemplateColumns: columns.map((c) => c.track).join(' ') };
  const cell = (c: FigureColumn<T>) => cn('min-w-0', c.right && 'text-right tabular-nums');
  return (
    <div role="table" aria-label={label}>
      <div role="row" style={grid} className="grid h-9.5 items-center gap-3 px-4 text-xs font-medium text-text-muted">
        {columns.map((c) => <span key={c.header} role="columnheader" className={cell(c)}>{c.header}</span>)}
      </div>
      {rows == null ? (
        <SkeletonRows label="Loading…" className="border-t border-divider" />
      ) : rows.length === 0 ? (
        <div className="border-t border-divider"><EmptyState kind="empty" title={empty.title} body={empty.body} /></div>
      ) : rows.map((row) => (
        <div key={rowKey(row)} role="row" style={grid} className={cn('box-content grid items-center gap-3 border-t border-divider px-4 text-ui', tall ? 'min-h-13' : 'min-h-11.5')}>
          {columns.map((c) => <span key={c.header} role="cell" className={cell(c)}>{c.cell(row)}</span>)}
        </div>
      ))}
    </div>
  );
}
