import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FIELD } from '@/components/shared/forms/field';
import { PriorityOptions, TechnicianOptions } from '@/components/shared/ticket/AssignOptions';
import { useBulkAssign } from '@/hooks/tickets/useBulkAssign';
import { usePriorities } from '@/hooks/usePriorities';
import { useFitTechnicians } from '@/hooks/useTechnicians';
import type { BulkResult, Ticket } from '@/types';

const KEEP = 'keep';

/** Who takes the job in the panel, at what priority, and what they are told. */
export function AssignForm({ ticket, onResult }: { ticket: Ticket; onResult: (result: BulkResult) => void }) {
  const { fit, loading } = useFitTechnicians(ticket);
  const { priorities } = usePriorities();
  const { assign, busy } = useBulkAssign();
  const noteId = useId();

  const [techId, setTechId] = useState('');
  const [priority, setPriority] = useState(KEEP);
  const [note, setNote] = useState('');
  const tech = fit.find((t) => String(t.id) === techId);

  const submit = async () => {
    if (!tech) return;
    const result = await assign([{ job: ticket, to: tech.id }], {
      priorityId: priority === KEEP ? undefined : Number(priority),
      note,
    });
    if (result) onResult(result);
  };

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-1.5">
        <span className="text-detail font-semibold">Assign to</span>
        <Select value={techId} onValueChange={setTechId}>
          <SelectTrigger aria-label="Assign to" className="w-full" disabled={fit.length === 0}>
            <SelectValue placeholder={loading ? 'Loading…' : fit.length ? 'Pick a technician' : 'Nobody covers this section here'} />
          </SelectTrigger>
          <SelectContent><TechnicianOptions technicians={fit} /></SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-detail font-semibold">Priority</span>
        <Select value={priority} onValueChange={setPriority}>
          <SelectTrigger aria-label="Priority" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={KEEP}>{ticket.priority ? `Keep ${ticket.priority.name}` : 'Keep as it is'}</SelectItem>
            <PriorityOptions priorities={priorities} />
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={noteId} className="text-detail font-semibold">Handover note (optional)</label>
        <Input id={noteId} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What the technician should know" className={`${FIELD} px-2.5`} />
      </div>
      <Button onClick={submit} disabled={!tech || busy}>{busy ? 'Assigning…' : 'Assign'}</Button>
    </div>
  );
}
