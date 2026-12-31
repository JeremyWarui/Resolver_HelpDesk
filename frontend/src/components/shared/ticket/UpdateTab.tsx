// The one place to move one job on: start it, hold it, resume it, resolve it or
// escalate it, with what was done. Its moves are `VALID_NEXT_STATUS`'s.

import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Camera, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { AREA } from '@/components/shared/forms/field';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Segmented } from '@/components/shared/forms/Segmented';
import { Avatar } from '@/components/shared/ticket/ActivityList';
import { relation } from '@/utils/identity';
import { Photo } from '@/components/shared/ticket/Photo';
import { Note } from '@/components/shared/ticket/Note';
import { GUTTER } from '@/components/shared/ticket/gutter';
import { cn } from '@/lib/utils';
import { handleDRFError } from '@/utils/handleDRFError';
import { isPhoto, moveJob, uploadAttachments, type TicketAttachmentRow } from '@/lib/api/tickets';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { useTicketFilterOptions } from '@/hooks/tickets/useTickets';
import { ESCALATION_LEVEL } from '@/constants/roles';
import { MOVED, NEXT_LEVEL, UPDATE_LABEL, defaultUpdateAction, updateActions, type UpdateAction } from '@/constants/tickets';
import type { AssignedUser, Ticket, TicketTimelineEvent } from '@/types';

/** The job Resolve & next goes to, and its room: after the slash on the same card, the full number off it. */
const jobLabel = (t: Ticket, from: Ticket) =>
  [t.job_card_no && t.job_card_no === from.job_card_no ? t.ticket_no.slice(t.job_card_no.length) : t.ticket_no, t.location_detail]
    .filter(Boolean).join(' · ');

export function UpdateTab({ ticket, events, me, photos, next, initial, onNext }: {
  ticket: Ticket;
  /** The job's trail, newest first. */
  events: TicketTimelineEvent[];
  me: number | undefined;
  photos: TicketAttachmentRow[];
  /** The viewer's next job still to finish, which Resolve & next opens. */
  next: Ticket | undefined;
  initial?: UpdateAction;
  onNext: (id: number) => void;
}) {
  const actions = updateActions(ticket);
  const [chosen, setChosen] = useState<UpdateAction>(initial && actions.includes(initial) ? initial : defaultUpdateAction(actions));
  const action = actions.includes(chosen) ? chosen : defaultUpdateAction(actions);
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

  /** The job is resolved whether or not its photos go up, so a failed upload says only that, and offers another go. */
  async function sendPhotos(files: File[]) {
    try {
      await uploadAttachments(ticket.id, files, 'after');
    } catch {
      toast.warning(`The photos on ${ticket.ticket_no} did not upload.`, { duration: 30_000, action: { label: 'Try again', onClick: () => sendPhotos(files) } });
    } finally {
      invalidate(ticket.id);
    }
  }

  async function submit(goNext: boolean) {
    if (!ready || busy) return;
    setBusy(true);
    try {
      await moveJob(ticket.id, action, { words, reason });
      toast.success(MOVED[action](ticket.ticket_no));
      if (action === 'resolve' && after.length) await sendPhotos(after.map((a) => a.file));
      setText(''); setReason(''); setAfter([]);
      if (goNext && next) onNext(next.id);
    } catch (error) {
      handleDRFError(error, `Could not ${UPDATE_LABEL[action].toLowerCase()} ${ticket.ticket_no}. Please try again.`);
    } finally {
      invalidate(ticket.id);
      setBusy(false);
    }
  }

  // The server says what the holder was told; the trail, who told them.
  const handedBy = events.find((e) => (e.event_type === 'assigned' || e.event_type === 'reassigned') && e.note === ticket.handover_note)?.actor;
  // The trail is newest first, so this is the latest.
  const reopened = events.find((e) => e.event_type === 'reopened');
  return (
    <>
      <div className={cn('flex flex-1 flex-col gap-4 py-5', GUTTER)}>
        {ticket.description && (
          <Said by={ticket.raised_by} when="wrote when raising it" ticket={ticket} me={me}>{ticket.description}</Said>
        )}
        {reopened?.note && reopened.actor && (
          <Said by={reopened.actor} when="said when reopening it" ticket={ticket} me={me}>{reopened.note}</Said>
        )}
        {ticket.handover_note && handedBy && (
          <Said by={handedBy} when="said when assigning it" ticket={ticket} me={me}>{ticket.handover_note}</Said>
        )}

        {actions.length > 1 && (
          <Segmented label="What to do" options={actions.map((a) => ({ value: a, label: UPDATE_LABEL[a] }))} value={action} onChange={pick} />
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
            <Textarea id="update-text" rows={4} value={text} placeholder={HINT[action]} onChange={(e) => setText(e.target.value)} className={AREA} />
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

      <div className={cn('sticky bottom-0 z-10 flex gap-2 border-t border-divider bg-card py-3.5', GUTTER)}>
        {action === 'resolve' && next ? (
          <>
            <Button variant="outline" className="h-10" disabled={!ready || busy} onClick={() => submit(false)}>Resolve only</Button>
            <Button className="h-10 min-w-0 flex-1 justify-between" disabled={!ready || busy} onClick={() => submit(true)}>
              <span>Resolve &amp; next</span>
              <span className="inline-flex min-w-0 items-center gap-1 font-medium opacity-85"><span className="truncate">{jobLabel(next, ticket)}</span><ChevronRight className="size-3.5" aria-hidden /></span>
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

/** What someone wrote for whoever does the job, over the moves it bears on. */
function Said({ by, when, ticket, me, children }: { by: AssignedUser; when: string; ticket: Ticket; me: number | undefined; children: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <Avatar name={by.full_name} tone={relation(by, ticket, me)} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-detail"><b className="font-semibold">{by.full_name.split(' ')[0]}</b> <span className="text-text-muted">{when}</span></span>
        <Note>{children}</Note>
      </div>
    </div>
  );
}

const PROMPT: Record<UpdateAction, (level: string) => string> = {
  start: () => '',
  hold: () => 'Details (optional)',
  reason: () => 'Details (optional)',
  resume: () => 'What changed (needed)',
  resolve: () => 'What was done (needed)',
  escalate: (level) => `Why it needs ${level} (needed)`,
};

/** What to write, where the move waits for words. */
const HINT: Partial<Record<UpdateAction, string>> = {
  resume: 'A few words on what lets the work go on',
  resolve: 'A few words. The requester reads this before rating.',
  escalate: 'A few words on what they should decide or provide',
};

const SUBMIT: Record<UpdateAction, (level: string) => string> = {
  start: () => 'Start work',
  hold: () => 'Put on hold',
  reason: () => 'Update reason',
  resume: () => 'Resume work',
  resolve: () => 'Resolve',
  escalate: (level) => `Escalate to ${level}`,
};
