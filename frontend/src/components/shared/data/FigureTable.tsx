import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface FigureColumn<T> {
  header: string;
  /** The heading is for screen readers only: the cells are buttons that say what they do. */
  hideHeader?: true;
  cell: (row: T) => ReactNode;
  /** The column's share of the table, as a width class. */
  width?: string;
  /** Takes a whole line on a phone. */
  wide?: true;
}

/**
 * A table of figures in a card, its first column naming the row.
 * On a phone each row is a block: the name, then its figures three to a line under their headings. Four columns stay one line.
 */
export function FigureTable<T>({ label, columns, rows, rowKey, empty = 'Nothing in this period.' }: {
  label: string;
  columns: FigureColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  empty?: string;
}) {
  const phone = columns.length === 4 ? 'max-sm:grid-cols-[1.7fr_1fr_1fr_.8fr]' : 'max-sm:grid-cols-3';
  return (
    <table aria-label={label} className="w-full border-collapse text-lead max-sm:block">
      <thead className="max-sm:hidden">
        <tr>
          {columns.map((c, i) => (
            <th key={c.header} scope="col" className={cn('h-10.5 border-b border-card-border bg-row-group px-1 text-left text-sm font-semibold text-text-label', i === 0 && 'pl-4', i === columns.length - 1 && 'pr-3', c.width)}>{c.hideHeader ? <span className="sr-only">{c.header}</span> : c.header}</th>
          ))}
        </tr>
      </thead>
      <tbody className="max-sm:block">
        {rows.map((row) => (
          <tr key={rowKey(row)} className={cn('hover:bg-row-group max-sm:grid max-sm:gap-x-3 max-sm:gap-y-2.5 max-sm:border-t max-sm:border-card-border max-sm:px-4 max-sm:py-3.5', phone)}>
            {columns.map((c, i) => (
              <td key={c.header} className={cn('h-12.5 border-t border-card-border px-1 leading-tight wrap-break-word tabular-nums sm:py-1.5 in-[tr:first-child]:border-t-0 max-sm:block max-sm:h-auto max-sm:border-0 max-sm:p-0',
                i === 0 && 'pl-4 font-semibold', i === columns.length - 1 && 'pr-3', i === 0 && columns.length !== 4 && 'max-sm:col-span-full max-sm:text-base', c.wide && 'max-sm:col-span-full')}>
                {(i > 0 || columns.length === 4) && <span className="mb-0.5 block text-detail font-normal text-text-muted sm:hidden">{i === 0 ? '\u00a0' : c.header}</span>}
                {c.cell(row)}
              </td>
            ))}
          </tr>
        ))}
        {rows.length === 0 && <tr className="max-sm:block"><td colSpan={columns.length} className="px-4 py-5.5 text-center text-sm text-text-muted max-sm:block">{empty}</td></tr>}
      </tbody>
    </table>
  );
}

/** A figure in red when it is bad news. */
export const Flagged = ({ bad, children }: { bad: boolean; children: ReactNode }) => <span className={cn(bad && 'font-semibold text-pill-critical')}>{children}</span>;
