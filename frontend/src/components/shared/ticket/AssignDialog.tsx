import { useId, useState } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FIELD } from '@/components/shared/forms/field';
import { DialogActions } from '@/components/shared/forms/DialogActions';
import { TechnicianOptions } from '@/components/shared/ticket/AssignOptions';
import { Pill } from '@/components/shared/ticket/Pill';
import { TicketNo } from '@/components/shared/ticket/TicketNo';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { useBulkAssign } from '@/hooks/tickets/useBulkAssign';
import { useFitTechnicians } from '@/hooks/useTechnicians';
import { plural } from '@/utils/format';
import type { BulkResult, Technician, Ticket } from '@/types';

/** Who each ticket goes to, by its id. */
type Chosen = ReadonlyMap<number, Technician>;

/** Hands out the ticked tickets: each to its own technician, or a whole section to one. Tickets with nobody chosen stay as they are. */
export function AssignDialog({ tickets, onClose, onResult }: {
  tickets: Ticket[];
  onClose: () => void;
  onResult: (result: BulkResult) => void;
}) {
  const [chosen, setChosen] = useState<Chosen>(new Map());
  const [note, setNote] = useState('');
  const { assign, busy } = useBulkAssign();
  const noteId = useId();

  // A technician covers a section at a campus, so the two together are what a group shares.
  const groups = new Map<string, Ticket[]>();
  for (const t of tickets) {
    const key = `${t.trade.id}:${t.requester_campus.id}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const campuses = new Set(tickets.map((t) => t.requester_campus.id)).size;

  const choose = (to: Ticket[], technician: Technician) =>
    setChosen((was) => new Map([...was, ...to.map((t) => [t.id, technician] as const)]));

  const submit = async () => {
    const result = await assign(tickets.flatMap((job) => { const to = chosen.get(job.id)?.id; return to ? [{ job, to }] : []; }), { note });
    // With no answer the dialog stays, as it was filled in.
    if (!result) return;
    onClose();
    onResult(result);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent aria-describedby={undefined} onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }}
        className="max-h-[90dvh] grid-rows-[auto_minmax(0,1fr)_auto_auto] outline-none sm:max-w-260 sm:rounded-panel">
        <DialogTitle className="text-xl leading-natural font-extrabold tracking-[-0.02em]">Assign {plural(tickets.length, 'ticket')}</DialogTitle>
        <div className="-mx-6 overflow-auto border-y border-card-border">
          <table className="w-full min-w-190 table-fixed text-left text-cell">
            <thead className="sticky top-0 z-10 bg-row-group">
              <tr className="h-11 font-bold [&>th]:px-2 [&>th:first-child]:pl-6 [&>th:last-child]:pr-6">
                <th className="w-32">Ticket No</th><th>Issue</th><th className="w-[20%]">Building</th><th className="w-24">Room/Area</th>
                <th className="w-22">Priority</th><th className="w-62">Assign to</th>
              </tr>
            </thead>
            {[...groups].map(([key, rows]) => (
              <SectionRows key={key} tickets={rows} chosen={chosen} onChoose={choose} withCampus={campuses > 1} />
            ))}
          </table>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={noteId} className="text-detail font-semibold">Note to the technicians (optional)</label>
          <Input id={noteId} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What they should know before they start" className={`${FIELD} px-2.5`} />
        </div>
        <DialogActions onCancel={onClose} onSubmit={submit} pending={busy} pendingLabel="Assigning…" disabled={chosen.size === 0}
          submitLabel={chosen.size ? `Assign ${plural(chosen.size, 'ticket')}` : 'Assign'} />
      </DialogContent>
    </Dialog>
  );
}

/** One section's tickets, under a line that gives them all to one technician. */
function SectionRows({ tickets, chosen, onChoose, withCampus }: {
  tickets: Ticket[];
  chosen: Chosen;
  onChoose: (to: Ticket[], technician: Technician) => void;
  withCampus: boolean;
}) {
  const { fit, loading } = useFitTechnicians(tickets[0]);
  const { trade, requester_campus: campus } = tickets[0];
  const same = new Set(tickets.map((t) => chosen.get(t.id)?.id));
  const everyone = same.size === 1 ? [...same][0] : undefined;

  const picker = (label: string, placeholder: string, value: number | undefined, to: Ticket[]) => (
    <Select value={value ? String(value) : ''} disabled={fit.length === 0}
      onValueChange={(id) => { const tech = fit.find((t) => String(t.id) === id); if (tech) onChoose(to, tech); }}>
      <SelectTrigger aria-label={label} className="w-full text-ui">
        <SelectValue placeholder={loading ? 'Loading…' : fit.length ? placeholder : 'Nobody covers this'} />
      </SelectTrigger>
      <SelectContent><TechnicianOptions technicians={fit} /></SelectContent>
    </Select>
  );
  const cell = (text: string | null | undefined, className = '') => (
    <td title={text ?? undefined} className={`truncate px-2 ${className}`}>{text || <span className="text-text-muted">-</span>}</td>
  );

  return (
    <tbody className="[&>tr]:h-12 [&>tr]:border-t [&>tr]:border-card-border">
      <tr className="bg-row-group font-semibold">
        <td colSpan={5} className="px-2 pl-6">
          <span className="inline-flex items-center gap-1.5">
            <TradeBadge code={trade.code} name={trade.name} />{withCampus && <span>· {campus.name}</span>}<span className="tabular-nums">({tickets.length})</span>
          </span>
        </td>
        <td className="px-2 pr-6">{tickets.length > 1 && picker(`Assign every ${trade.name} ticket to`, 'All to one technician', everyone, tickets)}</td>
      </tr>
      {tickets.map((t) => (
        <tr key={t.id}>
          <td className="px-2 pl-6"><TicketNo no={t.ticket_no} /></td>
          {cell(t.service_item, 'font-semibold')}
          {cell(t.facility)}
          {cell(t.location_detail)}
          <td className="px-2"><Pill priority={t.priority} /></td>
          <td className="px-2 pr-6">{picker(`Assign ${t.ticket_no} to`, t.assigned_to ? `With ${t.assigned_to.full_name}` : 'Pick a technician', chosen.get(t.id)?.id, [t])}</td>
        </tr>
      ))}
    </tbody>
  );
}
