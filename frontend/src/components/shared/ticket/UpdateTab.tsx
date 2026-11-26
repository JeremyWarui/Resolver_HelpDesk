// The one place to move one job on: start it, hold it, resume it, resolve it or
// escalate it, with what was done. Its moves are `VALID_NEXT_STATUS`'s.

import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Camera, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { Avatar } from '@/components/shared/ticket/ActivityList';
import { relation } from '@/utils/identity';
import { Photo } from '@/components/shared/ticket/Photo';
import { escalateTicket, isPhoto, startWork, updateTicketStatus, uploadAttachments, type TicketAttachmentRow } from '@/lib/api/tickets';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { useTicketFilterOptions } from '@/hooks/tickets/useTickets';
import { ESCALATION_LEVEL } from '@/constants/roles';
import { VALID_NEXT_STATUS } from '@/constants/tickets';
import type { Ticket } from '@/types';

export type UpdateAction = 'start' | 'hold' | 'resume' | 'reason' | 'resolve' | 'escalate';

const LABEL: Record<UpdateAction, string> = {
  start: 'Start', hold: 'Hold', resume: 'Resume', reason: 'Change reason', resolve: 'Resolve', escalate: 'Escalate',
};

const NEXT_LEVEL: Partial<Record<NonNullable<Ticket['current_level']>, 'hos' | 'hod'>> = { technician: 'hos', hos: 'hod' };

/** What can be done to the job from where it stands: its next statuses, a new reason while held, and escalating while held. */
function updateActions(ticket: Ticket): UpdateAction[] {
  const actions = (VALID_NEXT_STATUS[ticket.status] ?? []).map((to): UpdateAction =>
    to === 'pending' ? 'hold' : to === 'resolved' ? 'resolve' : ticket.status === 'pending' ? 'resume' : 'start');
  if (ticket.status === 'pending') actions.splice(1, 0, 'reason');
  if (ticket.status !== 'assigned' && NEXT_LEVEL[ticket.current_level ?? 'technician']) actions.push('escalate');
  return actions;
}

/** The number after a card's slash and the room, as Resolve & next names the job it goes to. */
const jobLabel = (t: Ticket) => [t.job_card_no ? t.ticket_no.slice(t.job_card_no.length) : t.ticket_no, t.location_detail].filter(Boolean).join(' · ');

export function UpdateTab({ ticket, me, photos, next, initial, onNext }: {
  ticket: Ticket;
  me: number | undefined;
  photos: TicketAttachmentRow[];
  /** The viewer's next job on the card still to finish, which Resolve & next opens. */
  next: Ticket | undefined;
  initial?: UpdateAction;
  onNext: (id: number) => void;
}) {
  const actions = updateActions(ticket);
  const [chosen, setChosen] = useState<UpdateAction>(initial && actions.includes(initial) ? initial : actions[0]);
  const action = actions.includes(chosen) ? chosen : actions[0];
  const [text, setText] = useState('');
  const [reason, setReason] = useState('');
  const [after, setAfter] = useState<{ file: File; url: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const invalidate = useTicketInvalidate();
  const { pendingReasons } = useTicketFilterOptions(action === 'hold' || action === 'reason');

  const level = NEXT_LEVEL[ticket.current_level ?? 'technician'];
  const words = text.trim();
  // A hold is said by its reason; the details are optional.
  const needsWords = action === 'resolve' || action === 'resume' || action === 'escalate';
  const reasonPicked = (action !== 'hold' && action !== 'reason') || reason !== '';
  const ready = action === 'start' || (reasonPicked && (!needsWords || words.length >= 3));

  const pick = (a: UpdateAction) => { setChosen(a); setText(''); setReason(''); };

  async function submit(goNext: boolean) {
    if (!ready || busy) return;
    setBusy(true);
    try {
      if (action === 'start') await startWork(ticket.id);
      else if (action === 'hold') await updateTicketStatus(ticket.id, 'pending', words, reason, words);
      else if (action === 'reason') await updateTicketStatus(ticket.id, 'pending', '', reason, words);
      else if (action === 'resume') await updateTicketStatus(ticket.id, 'in_progress', words);
      else if (action === 'escalate') await escalateTicket(ticket.id, words);
      else {
        await updateTicketStatus(ticket.id, 'resolved', words);
        if (after.length) await uploadAttachments(ticket.id, after.map((a) => a.file), 'after');
      }
      toast.success(DONE[action](ticket.ticket_no));
      setText(''); setReason(''); setAfter([]);
      if (goNext && next) onNext(next.id);
    } catch {
      toast.error(`Could not ${LABEL[action].toLowerCase()} ${ticket.ticket_no}. Please try again.`);
    } finally {
      invalidate(ticket.id);
      setBusy(false);
    }
  }

  const requester = ticket.raised_by;
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4.5 py-4">
        {ticket.description && (
          <div className="flex items-start gap-2.5">
            <Avatar name={requester.full_name} tone={relation(requester, ticket, me)} />
            <div className="flex flex-1 flex-col gap-1">
              <span className="text-detail"><b className="font-semibold">{requester.full_name.split(' ')[0]}</b> <span className="text-text-muted">wrote when raising it</span></span>
              <p className="rounded-lg border border-divider bg-row-group px-3 py-2.25 text-ui leading-[1.45] whitespace-pre-wrap">{ticket.description}</p>
            </div>
          </div>
        )}

        {actions.length > 1 && (
          <div role="radiogroup" aria-label="What to do" className="mt-1 flex gap-0.5 rounded-lg bg-subtle p-0.75">
            {actions.map((a) => (
              <button key={a} type="button" role="radio" aria-checked={a === action} onClick={() => pick(a)}
                className={cn('flex-1 rounded-md py-1.5 text-ui font-semibold',
                  a === action ? 'bg-card text-text shadow-segment' : 'text-text-muted hover:text-text')}>
                {LABEL[a]}
              </button>
            ))}
          </div>
        )}

        {(action === 'hold' || action === 'reason') && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="update-reason" className="text-detail font-semibold">{action === 'reason' ? 'Now waiting for' : 'Waiting for'}</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger id="update-reason"><SelectValue placeholder="Pick a reason" /></SelectTrigger>
              <SelectContent>
                {pendingReasons.filter((r) => action !== 'reason' || r.value !== ticket.pending_reason).map((r) => (
                  <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {action !== 'start' && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="update-text" className="text-detail font-semibold">{PROMPT[action](level ? ESCALATION_LEVEL[level].full : '')}</Label>
            <Textarea id="update-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} className="resize-none text-ui leading-normal" />
          </div>
        )}

        {action === 'resolve' && (
          <div className="flex flex-wrap items-center gap-2">
            {photos.filter(isPhoto).map((p) => <Photo key={p.id} photo={p} />)}
            {after.map((a) => <Photo key={a.url} photo={{ url: a.url, original_name: a.file.name, stage: 'after' }} />)}
            <button type="button" onClick={() => fileInput.current?.click()}
              className="inline-flex h-15 w-21 flex-col items-center justify-center gap-0.5 rounded-lg border-[1.5px] border-dashed border-control-border text-xs font-semibold text-text-muted hover:text-text">
              <Camera className="size-4" aria-hidden />After photo
            </button>
            <input ref={fileInput} type="file" accept="image/*" multiple hidden aria-label="After photo"
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []).map((file) => ({ file, url: URL.createObjectURL(file) }));
                setAfter((had) => [...had, ...picked]);
                e.target.value = '';
              }} />
          </div>
        )}
      </div>

      <div className="flex gap-2 border-t border-divider px-4.5 py-3">
        {action === 'resolve' && next ? (
          <>
            <Button variant="outline" className="h-10" disabled={!ready || busy} onClick={() => submit(false)}>Resolve only</Button>
            <Button className="h-10 flex-1 justify-between" disabled={!ready || busy} onClick={() => submit(true)}>
              <span>Resolve &amp; next</span>
              <span className="inline-flex items-center gap-1 font-medium opacity-85">{jobLabel(next)}<ChevronRight className="size-3.5" aria-hidden /></span>
            </Button>
          </>
        ) : (
          <Button className="h-10 flex-1" disabled={!ready || busy} onClick={() => submit(false)}>
            {SUBMIT[action](level ? ESCALATION_LEVEL[level].full : '')}
          </Button>
        )}
      </div>
    </>
  );
}

const PROMPT: Record<UpdateAction, (level: string) => string> = {
  start: () => '',
  hold: () => 'Details',
  reason: () => 'Details',
  resume: () => 'What changed',
  resolve: () => 'What was done',
  escalate: (level) => `Why it needs ${level}`,
};

const SUBMIT: Record<UpdateAction, (level: string) => string> = {
  start: () => 'Start work',
  hold: () => 'Put on hold',
  reason: () => 'Update reason',
  resume: () => 'Resume work',
  resolve: () => 'Resolve',
  escalate: (level) => `Escalate to ${level}`,
};

const DONE: Record<UpdateAction, (no: string) => string> = {
  start: (no) => `Started ${no}.`,
  hold: (no) => `${no} is on hold.`,
  reason: (no) => `${no}: reason updated.`,
  resume: (no) => `${no} resumed.`,
  resolve: (no) => `${no} resolved.`,
  escalate: (no) => `${no} escalated.`,
};
