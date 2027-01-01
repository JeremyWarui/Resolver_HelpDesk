import { ArrowDown, ArrowUp } from 'lucide-react';
import { COLUMNS, type ColumnId } from '@/constants/ticketColumns';

/** A column's heading. Clicking one that sorts goes ascending, then turns it round each time. */
export function HeaderCell({ id, ordering, onSort }: { id: ColumnId; ordering: string; onSort: (ordering: string) => void }) {
  const { header, sortField } = COLUMNS[id];
  if (!sortField) return <span role="columnheader" title={header} className="min-w-0 truncate">{header}</span>;
  const state = ordering === sortField ? 'ascending' : ordering === `-${sortField}` ? 'descending' : 'none';
  const Arrow = state === 'ascending' ? ArrowUp : ArrowDown;
  return (
    <span role="columnheader" aria-sort={state} className="min-w-0">
      <button type="button" title={header} onClick={() => onSort(state === 'ascending' ? `-${sortField}` : sortField)}
        className="flex h-9 max-w-full items-center gap-0.5 hover:text-action">
        <span className="truncate">{header}</span>
        {state !== 'none' && <Arrow className="size-3.5 shrink-0" aria-hidden />}
      </button>
    </span>
  );
}
