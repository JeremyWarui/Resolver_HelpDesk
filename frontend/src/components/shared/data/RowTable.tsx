import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';

/** Where a cell goes when a phone draws the row over two lines; a cell with no place is left out. */
const PLACE = {
  'top left': 'max-sm:col-start-1 max-sm:row-start-1 max-sm:text-base',
  'top right': 'max-sm:col-start-2 max-sm:row-start-1 max-sm:justify-self-end max-sm:text-right',
  'low left': 'max-sm:col-start-1 max-sm:row-start-2 max-sm:text-text-muted',
  'low right': 'max-sm:col-start-2 max-sm:row-start-2 max-sm:justify-self-end max-sm:text-right max-sm:text-text-muted',
  'last line': 'max-sm:col-span-full max-sm:row-start-3 max-sm:text-ui max-sm:text-text-muted',
  'full line': 'max-sm:col-span-full max-sm:mt-1',
} as const;

export interface RowColumn<T> {
  header: string;
  cell: (row: T) => ReactNode;
  /** In pixels, set for every column of a page's table, which shares out what is left over. */
  width?: number;
  /** The width on a small laptop, where it is not simply a little less. */
  tight?: number;
  /** What the column sorts by: a value of the row, or the field the server sorts on. One with none does not sort. */
  sort?: ((row: T) => string | number) | string;
  /** The cell that opens the row for a keyboard; the first column where none says so. */
  opens?: true;
  phone?: keyof typeof PLACE;
  /** Written before the value on a phone, where there is no heading. */
  phoneLabel?: string;
  /** Extra classes for the heading and its cells, such as when to leave the column out. */
  className?: string;
}

export interface Sort { header: string; down: boolean }

/** Rows gathered under a heading, which folds them. */
export interface RowGroup<T> { key: string; heading?: ReactNode; rows: T[]; folded?: boolean }

export interface Ticks<T> { has: (row: T) => boolean; can: (row: T) => boolean; set: (rows: T[], on: boolean) => void; name: (row: T) => string }

/**
 * A table of records: one line each, and two on a phone.
 * `register` fills a page, with set widths and headings that sort; `tickets` is one with each value cut to its line; `card` sits inside a card.
 */
export function RowTable<T>({ label, look, columns, rows, groups = [{ key: '', rows }], rowKey, rowClass, onOpen, current, sort, onSort, ticks }: {
  /** Names the table for screen readers. */
  label: string;
  look: 'register' | 'tickets' | 'card';
  columns: RowColumn<T>[];
  /** Every row on the page. */
  rows: T[];
  /** The same rows under headings. */
  groups?: RowGroup<T>[];
  rowKey: (row: T) => number;
  /** A row's own colour. */
  rowClass?: (row: T) => string | undefined;
  onOpen?: (row: T) => void;
  current?: number | null;
  sort?: Sort | null;
  onSort?: (sort: Sort) => void;
  ticks?: Ticks<T>;
}) {
  const register = look !== 'card';
  const opener = Math.max(0, columns.findIndex((c) => c.opens));
  const pad = register ? 'px-1.75 first:pl-5 last:pr-4 sm:@max-[1130px]/page:px-1.25 sm:@max-[1130px]/page:first:pl-5 sm:@max-[1130px]/page:last:pr-4' : 'px-1.25 first:pl-3.5 last:pr-3';
  const tickable = ticks ? rows.filter(ticks.can) : [];
  const ticked = ticks ? tickable.filter(ticks.has).length : 0;
  return (
    <div className="overflow-x-auto">
      <table aria-label={label}
        className={cn('w-full border-collapse text-lead max-sm:block', register && 'table-fixed sm:@max-[1130px]/page:text-row', look === 'tickets' && 'sm:text-row sm:@max-[1130px]/page:text-sm')}>
        <thead className="max-sm:hidden">
          <tr className="bg-row-group text-left">
            {ticks && (
              <th scope="col" className={cn('w-13', pad)}>
                <Checkbox aria-label="Select every row" disabled={!tickable.length} checked={ticked === 0 ? false : ticked === tickable.length || 'indeterminate'} onCheckedChange={(on) => ticks.set(tickable, on === true)} />
              </th>
            )}
            {columns.map((c) => {
              const on = sort?.header === c.header;
              const Arrow = on && sort.down ? ArrowDown : ArrowUp;
              return (
                <th key={c.header} scope="col" aria-sort={on ? (sort.down ? 'descending' : 'ascending') : undefined}
                  style={c.width ? { '--w': `${c.width}px`, '--tight': `${c.tight ?? c.width * 0.94}px` } as CSSProperties : undefined}
                  className={cn(c.width && 'w-(--w) @max-[1130px]/page:w-(--tight)', register ? 'h-13.5 font-bold text-text' : 'h-10.5 border-b border-card-border text-sm font-semibold whitespace-nowrap text-text-label', pad, c.className)}>
                  {c.sort && onSort ? (
                    <button type="button" onClick={() => onSort({ header: c.header, down: on ? !sort.down : typeof c.sort === 'function' && !!rows.length && typeof c.sort(rows[0]) === 'number' })}
                      className="inline-flex h-9 max-w-full items-center gap-0.5 text-left hover:text-action">
                      {c.header}{on && <Arrow className="size-3.25 shrink-0" aria-hidden />}
                    </button>
                  ) : c.header}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="max-sm:block">
          {groups.map((g) => (
            <Fragment key={g.key}>
              {g.heading && (
                <tr className="border-t border-card-border bg-row-group max-sm:block">
                  <td colSpan={columns.length + (ticks ? 1 : 0)} className="h-11 px-5 max-sm:block max-sm:h-auto max-sm:px-3.5 max-sm:py-2">{g.heading}</td>
                </tr>
              )}
              {!g.folded && g.rows.map((row) => {
            const open = onOpen && (() => onOpen(row));
            return (
              <tr key={rowKey(row)} data-row={rowKey(row)} aria-current={current === rowKey(row) || undefined} aria-selected={ticks ? ticks.has(row) : undefined}
                onClick={open && ((e) => { if (!(e.target as Element).closest('a,button,input,[role=combobox],[role=radiogroup]')) open(); })}
                className={cn('border-t border-card-border max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_fit-content(50%)] max-sm:gap-x-3 max-sm:gap-y-1 max-sm:px-4 max-sm:py-2.75 max-sm:first:border-t-0',
                  open && 'cursor-pointer hover:bg-row-group', ticks?.has(row) && 'bg-row-selected hover:bg-row-selected', rowClass?.(row), current === rowKey(row) && 'bg-row-selected shadow-current')}>
                {ticks && (
                  <td className={cn('max-sm:hidden', pad)}>
                    {ticks.can(row) && <Checkbox aria-label={`Select ${ticks.name(row)}`} checked={ticks.has(row)} onCheckedChange={(on) => ticks.set([row], on === true)} />}
                  </td>
                )}
                {columns.map((c, i) => (
                  <td key={c.header} className={cn(register ? 'h-11.5' : 'h-12.5', 'leading-tight tabular-nums max-sm:block max-sm:h-auto max-sm:min-w-0 max-sm:p-0!', look === 'tickets' ? 'sm:truncate' : look === 'register' ? 'wrap-anywhere sm:py-1' : 'wrap-break-word sm:py-1.5', pad, c.className, c.phone ? PLACE[c.phone] : 'max-sm:hidden')}>
                    {c.phoneLabel && <span className="text-text-muted sm:hidden">{c.phoneLabel} </span>}
                    {i === opener && open ? <button type="button" onClick={open} className={cn('text-left font-semibold hover:underline', look === 'tickets' && 'sm:max-w-full sm:truncate sm:align-bottom')}>{c.cell(row)}</button> : c.cell(row)}
                  </td>
                ))}
              </tr>
            );
          })}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What a cell shows when it holds nothing. */
export const NONE = <span className="text-text-muted">-</span>;
/** A word in a cell that something is missing or late. */
export const Bad = ({ children }: { children: ReactNode }) => <span className="font-semibold text-pill-critical">{children}</span>;
