import { flexRender } from '@tanstack/react-table';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { COLUMNS, type ColumnId } from '@/constants/ticketColumns';

/** A column's heading. Clicking one that sorts goes ascending, descending, then back to the default. */
export function HeaderCell({ id, ordering, onSort }: { id: ColumnId; ordering?: string; onSort: (o: string | undefined) => void }) {
  const col = COLUMNS[id];
  const header = typeof col.header === 'string' ? col.header : flexRender(col.header, {} as never);
  if (!col.sortField) return <span role="columnheader" className="min-w-0 truncate">{header}</span>;
  const field = col.sortField;
  const reversed = field.startsWith('-') ? field.slice(1) : `-${field}`;
  const state = ordering === field ? 'ascending' : ordering === reversed ? 'descending' : 'none';
  const next = { none: field, ascending: reversed, descending: undefined }[state];
  return (
    <span role="columnheader" aria-sort={state} className="min-w-0">
      <button type="button" onClick={() => onSort(next)} className="inline-flex items-center gap-1 hover:text-text">
        {header}
        {state === 'ascending' && <ArrowUp className="size-3" aria-hidden />}
        {state === 'descending' && <ArrowDown className="size-3" aria-hidden />}
      </button>
    </span>
  );
}
