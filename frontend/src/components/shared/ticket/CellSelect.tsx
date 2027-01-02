// Dropdowns inside a table row: who has a ticket, its priority, and the section on the New Ticket form.

import { useState, type ReactNode } from 'react';
import { Select, SelectContent, SelectTrigger } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { Pill } from '@/components/shared/ticket/Pill';
import { PriorityOptions, TechnicianOptions } from '@/components/shared/ticket/AssignOptions';
import { useBulkAssign } from '@/hooks/tickets/useBulkAssign';
import { useSetPriority } from '@/hooks/tickets/useSetPriority';
import { usePriorities } from '@/hooks/usePriorities';
import { useFitTechnicians } from '@/hooks/useTechnicians';
import type { BulkResult, Ticket } from '@/types';

/** The dropdown they share: what the cell shows, with an arrow, and its options. A press on it never opens the row, and it keeps the focus while it saves. */
export function CellSelect({ label, value, onPick, busy = false, onOpenChange, onCloseAutoFocus, className, shown, children }: {
  label: string;
  value: string;
  onPick: (value: string) => void;
  busy?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Called as it closes, before the focus goes back to it. */
  onCloseAutoFocus?: (e: Event) => void;
  className?: string;
  shown: ReactNode;
  children: ReactNode;
}) {
  return (
    <span onClick={(e) => e.stopPropagation()}>
      <Select value={value} onValueChange={(next) => !busy && onPick(next)} onOpenChange={onOpenChange}>
        <SelectTrigger aria-label={label} aria-busy={busy}
          className={cn('-mx-1.25 w-[calc(100%+0.625rem)] justify-start gap-1 rounded-sm border-transparent bg-transparent px-1 text-[1em] shadow-none in-[tr:hover]:border-control-border in-[tr:hover]:bg-card data-[size=default]:h-8.5 max-sm:border-control-border max-sm:text-sm [&>svg]:size-3.5', className)}>
          {shown}
        </SelectTrigger>
        <SelectContent onCloseAutoFocus={onCloseAutoFocus}>{children}</SelectContent>
      </Select>
    </span>
  );
}

/** Who has the ticket; picking someone assigns it to them. */
export function AssigneeSelect({ ticket, onResult, className }: { ticket: Ticket; onResult: (result: BulkResult) => void; className?: string }) {
  const [opened, setOpened] = useState(false);
  const { fit, loading } = useFitTechnicians(ticket, opened);
  const { assign, busy } = useBulkAssign();
  const who = ticket.assigned_to;

  const pick = async (id: string) => {
    const tech = fit.find((t) => String(t.id) === id);
    const result = tech && await assign([{ job: ticket, to: tech.id }]);
    if (result) onResult(result);
  };

  return (
    <CellSelect label={`Assign ${ticket.ticket_no}`} value={who ? String(who.id) : ''} onPick={pick} busy={busy} className={className}
      onOpenChange={(open) => open && setOpened(true)}
      shown={<span title={who?.full_name} className={who ? 'truncate' : 'truncate text-text-muted'}>{who?.full_name ?? 'Assign to'}</span>}>
      {fit.length > 0 ? <TechnicianOptions technicians={fit} /> : (
        <p className="px-2 py-1.5 text-ui text-text-muted">{loading ? 'Loading…' : 'Nobody covers this section here'}</p>
      )}
    </CellSelect>
  );
}

/** The ticket's priority; picking another sets it. */
export function PrioritySelect({ ticket }: { ticket: Ticket }) {
  const { priorities } = usePriorities();
  const { set, busy } = useSetPriority();
  return (
    <CellSelect label={`Priority of ${ticket.ticket_no}`} value={String(priorities.find((p) => p.name === ticket.priority?.name)?.id ?? '')} busy={busy}
      onPick={(id) => { const p = priorities.find((x) => String(x.id) === id); if (p) void set([ticket], p); }}
      shown={<Pill priority={ticket.priority} />}>
      <PriorityOptions priorities={priorities} />
    </CellSelect>
  );
}
