import { useId, useState } from 'react';
import { toast } from 'sonner';
import { Phone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { PriorityOptions, TechnicianOptions } from '@/components/shared/ticket/AssignOptions';
import { AskPopup, type Ask } from '@/components/shared/ticket/AskPopup';
import { RateJob } from '@/components/shared/ticket/RateJob';
import { ESCALATION_LEVEL } from '@/constants/roles';
import { MOVED, MOVE_LABEL, NEXT_LEVEL, NEXT_MOVE, isLive, type JobMove } from '@/constants/tickets';
import { useBulkAssign } from '@/hooks/tickets/useBulkAssign';
import { useSetPriority } from '@/hooks/tickets/useSetPriority';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { usePriorities } from '@/hooks/usePriorities';
import { useFitTechnicians } from '@/hooks/useTechnicians';
import { cancelJob, moveJob, reopenTicket } from '@/lib/api/tickets';
import type { Ticket } from '@/types';
import { handleDRFError } from '@/utils/handleDRFError';
import { firstName } from '@/utils/identity';

const WIDE = 'h-11 w-full';

/** Makes one change to a ticket, says how it went, and shows it. Answers whether it went through. */
function useChange(ticket: Ticket) {
  const invalidate = useTicketInvalidate();
  return async (change: () => Promise<void>, said: string): Promise<boolean> => {
    try {
      await change();
      toast.success(said);
      return true;
    } catch (error) {
      handleDRFError(error, `Could not change ${ticket.ticket_no}. Please try again.`);
      return false;
    } finally {
      invalidate(ticket.id);
    }
  };
}

const placed = (t: Ticket) => [t.service_item, t.facility, t.location_detail].filter(Boolean).join(', ');

/** The technician's own job: its next step, holding it, asking for help, and calling whoever reported it. */
export function WorkActions({ ticket }: { ticket: Ticket }) {
  const change = useChange(ticket);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<'hold' | 'escalate' | null>(null);
  const id = useId();
  const next = NEXT_MOVE[ticket.status];
  if (!next || !isLive(ticket)) return null;

  const who = firstName(ticket.raised_by.full_name);
  const level = NEXT_LEVEL[ticket.current_level ?? 'technician'];
  const held = ticket.status === 'pending';
  const move = (to: JobMove, said = '', reason = '') => change(() => moveJob(ticket.id, to, { words: said, reason }), MOVED[to](ticket.ticket_no));
  const ask: Record<'hold' | 'escalate', Ask> = {
    hold: { title: held ? 'Change the reason' : 'Put on hold', label: 'Note, if it helps', submit: held ? 'Save' : 'Put on hold', seenBy: `The HOS and ${who} both see this.`, hold: true },
    escalate: { title: `Escalate to ${level && ESCALATION_LEVEL[level].full}`, label: 'What do you need from them?', submit: 'Escalate' },
  };

  return (
    <>
      {next === 'resolve' && (
        <div>
          <Label htmlFor={id}>What was done</Label>
          <Textarea id={id} rows={2} value={words} placeholder="Replaced the washer" aria-describedby={`${id}-seen`} onChange={(e) => setWords(e.target.value)} className="min-h-19" />
          <p id={`${id}-seen`} className="mt-1.5 text-sm text-text-muted">{who} and the HOS both see this.</p>
        </div>
      )}
      <Button className={WIDE} disabled={busy || (next === 'resolve' && words.trim().length < 3)}
        onClick={async () => { setBusy(true); if (await move(next, words.trim())) setWords(''); setBusy(false); }}>{MOVE_LABEL[next]}</Button>
      {(held || ticket.status === 'in_progress') && <Button variant="outline" className={WIDE} onClick={() => setAsking('hold')}>{ask.hold.title}</Button>}
      {(held || ticket.status === 'in_progress') && level && <Button variant="outline" className={WIDE} onClick={() => setAsking('escalate')}>{ask.escalate.title}</Button>}
      <Call ticket={ticket} />
      {asking && <AskPopup ask={ask[asking]} sub={placed(ticket)} onClose={() => setAsking(null)} onSend={(said, reason) => move(asking, said, reason)} />}
    </>
  );
}

/** Calls whoever reported it, when they left a number. */
function Call({ ticket }: { ticket: Ticket }) {
  if (!ticket.contact_phone) return null;
  return <Button asChild variant="outline" className={WIDE}><a href={`tel:${ticket.contact_phone}`}><Phone />Call {firstName(ticket.raised_by.full_name)}</a></Button>;
}

/** The supervisor's: who has a live ticket, with a note to them, and its priority. */
export function AssignActions({ ticket }: { ticket: Ticket }) {
  const { fit, loading } = useFitTechnicians(ticket);
  const { priorities } = usePriorities();
  const { assign, undo, busy } = useBulkAssign();
  const priority = useSetPriority();
  const [chosen, setChosen] = useState('');
  const [note, setNote] = useState('');
  const id = useId();

  const holder = ticket.assigned_to;
  const to = fit.find((t) => String(t.id) === chosen && t.id !== holder?.id);
  const give = async () => {
    const result = to && await assign([{ job: ticket, to: to.id }], { note });
    if (!result) return;
    const [job] = result.jobs;
    setChosen('');
    setNote('');
    if (!job.ok) return void toast.error(`${ticket.ticket_no} was not assigned. ${job.reason ?? ''}`.trim());
    const token = result.undo_token;
    toast.success(`${ticket.ticket_no} assigned to ${job.assignee.full_name}.`, token
      ? { duration: (result.undo_seconds ?? 0) * 1000, action: { label: 'Undo', onClick: () => undo(token) } } : undefined);
  };

  return (
    <>
      <div>
        <Label htmlFor={`${id}-to`}>Assigned to</Label>
        {!loading && fit.length === 0 ? <p className="text-text-muted">Nobody does {ticket.trade.name.toLowerCase()} here.</p> : (
          <Select value={chosen || String(holder?.id ?? '')} onValueChange={setChosen}>
            <SelectTrigger id={`${id}-to`} className="w-full"><SelectValue placeholder={holder?.full_name ?? 'Choose'} /></SelectTrigger>
            <SelectContent><TechnicianOptions technicians={fit} /></SelectContent>
          </Select>
        )}
        {to && (
          <>
            <Label htmlFor={`${id}-note`} className="mt-2.5">Note to {firstName(to.full_name)} (optional)</Label>
            <Textarea id={`${id}-note`} rows={2} value={note} placeholder="What they should know before they start" onChange={(e) => setNote(e.target.value)} />
            <Button className={`${WIDE} mt-2`} disabled={busy} onClick={give}>Assign to {firstName(to.full_name)}</Button>
          </>
        )}
      </div>
      <div>
        <Label htmlFor={`${id}-priority`}>Priority</Label>
        <Select value={String(priorities.find((p) => p.name === ticket.priority?.name)?.id ?? '')} disabled={priority.busy}
          onValueChange={(next) => { const p = priorities.find((x) => String(x.id) === next); if (p) void priority.set([ticket], p); }}>
          <SelectTrigger id={`${id}-priority`} className="w-full"><SelectValue placeholder="Choose" /></SelectTrigger>
          <SelectContent><PriorityOptions priorities={priorities} /></SelectContent>
        </Select>
      </div>
      <Call ticket={ticket} />
    </>
  );
}

/** Whoever raised it rates it once resolved, and may cancel it while nobody has it. */
export function RequesterActions({ ticket }: { ticket: Ticket }) {
  const change = useChange(ticket);
  const [asking, setAsking] = useState(false);
  if (ticket.status === 'resolved') return <div><p className="mb-1 text-ui font-semibold">Rate the work</p><RateJob job={ticket} /></div>;
  if (ticket.status !== 'open') return null;
  return (
    <>
      <Button variant="outline" className={WIDE} onClick={() => setAsking(true)}>Cancel ticket</Button>
      {asking && (
        <AskPopup sub={placed(ticket)} ask={{ title: 'Cancel this ticket?', label: 'Why, if it helps', submit: 'Cancel ticket', optional: true, danger: true }}
          onClose={() => setAsking(false)} onSend={(note) => change(() => cancelJob(ticket.id, note), `${ticket.ticket_no} is cancelled.`)} />
      )}
    </>
  );
}

/** Sends a finished ticket back to be worked again, with what is still wrong. */
export function ReopenAction({ ticket }: { ticket: Ticket }) {
  const change = useChange(ticket);
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button variant="outline" className={WIDE} onClick={() => setAsking(true)}>Not fixed, open it again</Button>
      {asking && (
        <AskPopup sub={placed(ticket)} ask={{ title: 'Open it again', label: 'What is still wrong?', placeholder: 'It started dripping again', submit: 'Open it again' }}
          onClose={() => setAsking(false)} onSend={(note) => change(() => reopenTicket(ticket.id, note), `${ticket.ticket_no} is open again.`)} />
      )}
    </>
  );
}
