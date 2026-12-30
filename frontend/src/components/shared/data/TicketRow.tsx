import type { CSSProperties } from 'react';
import { flexRender, type Row } from '@tanstack/react-table';
import { Checkbox } from '@/components/ui/checkbox';
import { openable } from '@/components/shared/data/openable';
import { escalatedTo } from '@/constants/tickets';
import { ESCALATION_LEVEL } from '@/constants/roles';
import { cn } from '@/lib/utils';
import type { Ticket } from '@/types';

/** An escalated row's colour, by the level it reached. */
const ESCALATED_ROW = { hos: 'bg-row-with-hos', hod: 'bg-row-with-hod' } as const;

/** One ticket in the table. */
export function TicketRow({ row, grid, onOpen, current, tint, ticked, onTick, flash }: {
  row: Row<Ticket>;
  /** The table's column widths. */
  grid: CSSProperties;
  onOpen?: (ticket: Ticket) => void;
  /** Open in the side panel. */
  current: boolean;
  /** Coloured when it has escalated. */
  tint: boolean;
  /** Undefined when the table does not tick rows. */
  ticked?: boolean;
  onTick: (on: boolean) => void;
  /** Just changed by a bulk action (true), or refused by it (false). */
  flash?: boolean;
}) {
  // The cells follow the table's columns while the row stays the same object, so the compiler must not cache them.
  'use no memo';
  const ticket = row.original;
  const level = tint ? escalatedTo(ticket) : null;
  const open = openable(onOpen && (() => onOpen(ticket)));
  return (
    <div
      role="row"
      data-job
      aria-selected={ticked}
      aria-current={current || undefined}
      data-escalated={level ?? undefined}
      {...open}
      style={grid}
      className={cn(
        // The line sits above the row's 44px.
        'box-content grid h-11 items-center gap-3 border-t border-divider px-3.5 text-ui',
        open.className,
        level && ESCALATED_ROW[level],
        ticked && 'bg-row-selected hover:bg-row-selected',
        flash === true && 'bg-row-done',
        flash === false && 'bg-row-failed',
        current && 'bg-row-selected shadow-current hover:bg-row-selected',
      )}
    >
      {ticked !== undefined && (
        <span role="cell" onClick={(e) => e.stopPropagation()}>
          <Checkbox checked={ticked} onCheckedChange={(on) => onTick(on === true)} aria-label={`Select ${ticket.ticket_no}`} />
        </span>
      )}
      {row.getVisibleCells().map((cell) => (
        <span key={cell.id} role="cell" className="min-w-0">{flexRender(cell.column.columnDef.cell, cell.getContext())}</span>
      ))}
    </div>
  );
}

/** What each row colour means, under a table that colours escalated rows. */
export function EscalationKey() {
  return (
    <p className="flex flex-wrap items-center gap-4 text-detail text-text-muted">
      {(['hos', 'hod'] as const).map((level) => (
        <span key={level} className="flex items-center gap-2">
          <span className={cn('h-3.5 w-5.5 rounded-sm border border-card-border', ESCALATED_ROW[level])} aria-hidden />
          Escalated to {ESCALATION_LEVEL[level].short}
        </span>
      ))}
    </p>
  );
}
