// One job, beside the list it was opened from: what it is, where it stands,
// and the one place to act on it. What each viewer sees is `PANEL`.

import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Camera, ChevronLeft, ChevronRight, ClipboardList, Link2, MoreHorizontal, RotateCcw, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { TabBar } from '@/components/shared/data/TabBar';
import { EmptyState } from '@/components/shared/feedback/EmptyState';
import { SidePanel } from '@/components/layout/SidePanel';
import { Pill } from '@/components/shared/ticket/Pill';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { ProgressSteps } from '@/components/shared/ticket/ProgressSteps';
import { TargetLine } from '@/components/shared/ticket/TargetLine';
import { ActivityList, Avatar } from '@/components/shared/ticket/ActivityList';
import { CommentList } from '@/components/shared/ticket/CommentList';
import { Photo } from '@/components/shared/ticket/Photo';
import { UpdateTab } from '@/components/shared/ticket/UpdateTab';
import { RateJobs } from '@/components/shared/ticket/RateJobs';
import { ReopenDialog } from '@/components/shared/ticket/ReopenDialog';
import { AssignForm } from '@/components/shared/ticket/AssignForm';
import { GUTTER } from '@/components/shared/ticket/gutter';
import {
  useTicketAttachments, useTicketComments, useTicketDetail, useTicketInvalidate, useTicketTimeline,
} from '@/hooks/tickets/useTicketDetail';
import { useNextJobs } from '@/hooks/tickets/useNextJobs';
import { canClaim, useClaim } from '@/hooks/tickets/useClaim';
import { useBulkAssign } from '@/hooks/tickets/useBulkAssign';
import { useCanAssign, useRole } from '@/lib/auth/permissions';
import { addComment, isPhoto, type TicketAttachmentRow } from '@/lib/api/tickets';
import { placeOf, toRate } from '@/components/shared/data/groups';
import { useAddPhotos } from '@/hooks/tickets/useAddPhotos';
import { useAuthStore } from '@/stores/authStore';
import { ROLE_BASE } from '@/constants/roles';
import { cardHref } from '@/constants/roleNav';
import { HELD_STATUSES, PANEL, isDone, REQUESTER_COMMENT_STATUSES, type PanelTab, type PanelViewer, type UpdateAction } from '@/constants/tickets';
import { formatPhoneLocal } from '@/utils/phone';
import { cn } from '@/lib/utils';
import type { BulkResult, Ticket } from '@/types';

const TAB_LABEL: Record<PanelTab, string> = { update: 'Update', activity: 'Activity', comments: 'Comments', photos: 'Photos' };

export function JobPanel({ ticketId, initial, onOpen, onClose }: {
  ticketId: number;
  /** Opens on the Update tab with this chosen, e.g. from a held job's Resume. */
  initial?: UpdateAction;
  onOpen: (id: number) => void;
  onClose: () => void;
}) {
  const titleId = useId();

  const { ticket, loading, error } = useTicketDetail(ticketId);

  return (
    <SidePanel labelledBy={titleId} width="job" onClose={onClose} closeOnOutsideClick>
      {loading ? (
        <div className={cn('flex flex-col gap-4 py-5', GUTTER)} aria-busy>
          <span id={titleId} className="sr-only">Loading job</span>
          <Skeleton className="h-4 w-40" /><Skeleton className="h-6 w-64" /><Skeleton className="h-16 w-full" /><Skeleton className="h-40 w-full" />
        </div>
      ) : error || !ticket ? (
        <>
          <h2 id={titleId} className="sr-only">Job not found</h2>
          <div className="flex justify-end p-2"><Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}><X /></Button></div>
          <EmptyState kind="error" title="Job not found" body="It may not exist, or it is outside what you can open." />
        </>
      ) : (
        <Job key={ticket.id} ticket={ticket} titleId={titleId} initial={initial} onOpen={onOpen} onClose={onClose} />
      )}
    </SidePanel>
  );
}

function Job({ ticket, titleId, initial, onOpen, onClose }: {
  ticket: Ticket;
  titleId: string;
  initial?: UpdateAction;
  onOpen: (id: number) => void;
  onClose: () => void;
}) {
  const me = useAuthStore((s) => s.user);
  const role = useRole();
  const canAssign = useCanAssign();
  const invalidate = useTicketInvalidate();

  // Staff who raised a job in their own scope still work it as staff; the server says which.
  const asRequester = ticket.viewer_is_requester ?? ticket.raised_by?.id === me?.id;
  const mine = me != null && ticket.assigned_to?.id === me.id;
  // Whoever holds the job works it, whatever their role; a supervisor watches and reassigns; the manager reads.
  const viewer: PanelViewer = asRequester ? 'requester'
    : mine || role === 'technician' ? 'technician'
    : role === 'manager' ? 'reader' : 'supervisor';
  const live = HELD_STATUSES.includes(ticket.status);
  const isWorker = viewer === 'technician' && mine;
  const canMove = live && isWorker;
  // Whoever raised a job may reopen it, whatever their role.
  const canReopen = isDone(ticket) && me != null && ticket.raised_by?.id === me.id;
  // Comments open once someone holds the job and close with it; among technicians only the assignee posts.
  const canComment = PANEL[viewer].acts && viewer !== 'requester' && ticket.assigned_to != null && ticket.status !== 'closed'
    && (viewer !== 'technician' || mine);
  const readsComments = viewer !== 'requester' || REQUESTER_COMMENT_STATUSES.includes(ticket.status);

  const { events, loading: eventsLoading } = useTicketTimeline(ticket.id);
  const { attachments } = useTicketAttachments(ticket.id);
  const { comments, loading: commentsLoading } = useTicketComments(readsComments ? ticket.id : null);

  const jobs = useNextJobs(ticket, { mine: asRequester, workerId: isWorker ? me?.id : undefined });

  const tabs = PANEL[viewer].tabs.filter((t) => (t === 'update' ? canMove : t === 'comments' ? readsComments : true));
  const [chosenTab, setTab] = useState<PanelTab>(tabs[0]);
  const tab = tabs.includes(chosenTab) ? chosenTab : tabs[0];
  const counts: Partial<Record<PanelTab, number>> = { comments: comments.length, photos: attachments.length };

  return (
    <>
      <div className={cn('flex shrink-0 items-center gap-1.5 pt-4 pb-2', GUTTER)}>
        <span className="shrink-0 font-mono text-xs text-text-body">{ticket.ticket_no}</span>
        {jobs.position && (
          <span className="truncate text-xs text-text-muted">· job {jobs.position.number} of {jobs.position.of}{isWorker ? ' for you' : ''}</span>
        )}
        <span className="flex-1" />
        {PANEL[viewer].acts && (
          <>
            <HeaderActions ticket={ticket} viewer={viewer} canAssign={canAssign && (ticket.status === 'open' || live)} canReopen={canReopen} />
            <span aria-hidden className="mx-0.5 h-4.5 w-px bg-chip-border" />
          </>
        )}
        <Button variant="ghost" size="icon" className="size-8" aria-label="Previous job" disabled={!jobs.previous} onClick={() => jobs.previous && onOpen(jobs.previous.id)}><ChevronLeft /></Button>
        <Button variant="ghost" size="icon" className="size-8" aria-label="Next job" disabled={!jobs.next} onClick={() => jobs.next && onOpen(jobs.next.id)}><ChevronRight /></Button>
        <Button variant="ghost" size="icon" className="size-8" aria-label="Close" onClick={onClose}><X /></Button>
      </div>

      {/* Everything under the toolbar scrolls as one, the tabs and the buttons staying in reach, so a short screen keeps its room for the work. */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto *:shrink-0">
        <header className={cn('flex flex-col gap-3 pt-2 pb-6', GUTTER)}>
          <h2 id={titleId} className="text-xl leading-natural font-extrabold tracking-[-0.02em]">
            {ticket.service_item}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={ticket.status} />
            <Pill priority={ticket.priority} />
            <TradeBadge code={ticket.trade?.code} name={ticket.trade?.name} />
            <Pill level={ticket.current_level} />
          </div>
        </header>

        {viewer === 'requester' && toRate(ticket) && (
          <section aria-label="Rate this fix" className={cn('pb-6', GUTTER)}>
            <div className="flex items-center gap-3 rounded-lg border border-divider bg-row-group p-4">
              <div className="flex flex-1 flex-col gap-1">
                <span className="text-ui font-semibold">Rate this fix</span>
                <span className="text-detail text-text-muted">Rating it closes the job. A comment is optional.</span>
              </div>
              <RateJobs jobs={[ticket]} stars="lg" />
            </div>
          </section>
        )}

        <div className={cn('flex flex-col gap-4', GUTTER)}>
          <ProgressSteps ticket={ticket} events={events} />
          <TargetLine ticket={ticket} />
        </div>

        <div className={cn('pt-5', GUTTER)}>
          <dl className="grid grid-cols-2 gap-x-4 border-t border-divider pt-5">
            <Fact label="Where" value={placeOf(ticket) || ticket.requester_campus?.name || '—'} />
            {PANEL[viewer].fact === 'requester' ? (
              <Fact label="Requester" value={<>
                {ticket.raised_by?.full_name}
                {ticket.contact_phone && <> · <a href={`tel:${ticket.contact_phone}`} className="text-link" title={formatPhoneLocal(ticket.contact_phone)}>Call</a></>}
              </>} />
            ) : (
              <Fact label="Technician" value={ticket.assigned_to?.full_name ?? <span className="text-text-muted">Unassigned</span>} />
            )}
          </dl>
        </div>

        <TabBar
          className={cn('sticky top-0 z-20 mt-6 bg-card', GUTTER)}
          label="Job"
          panelId="job-panel-tab"
          active={tab}
          onSelect={setTab}
          tabs={tabs.map((key) => ({ key, label: TAB_LABEL[key], count: counts[key] }))}
        />

        <div id="job-panel-tab" role="tabpanel" aria-labelledby={`job-panel-tab-tab-${tab}`} className="flex flex-1 flex-col">
          {tab === 'update' ? (
            <UpdateTab ticket={ticket} events={events} me={me?.id} photos={attachments} next={jobs.toFinish} initial={initial} onNext={onOpen} />
          ) : (
            <>
              <div className={cn('flex-1 pt-5', GUTTER)}>
                {tab === 'activity' && (
                  <ActivityList ticket={ticket} events={events} photos={attachments} me={me?.id} cardSize={jobs.cardSize} loading={eventsLoading} />
                )}
                {tab === 'comments' && <CommentList ticket={ticket} comments={comments} me={me?.id} loading={commentsLoading} />}
                {tab === 'photos' && <Photos attachments={attachments} />}
              </div>
              {canComment && <CommentBox ticket={ticket} onSent={() => { invalidate(ticket.id); setTab('comments'); }} />}
            </>
          )}
        </div>
      </div>
    </>
  );
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="text-ui leading-normal font-medium break-words">{value}</dd>
    </div>
  );
}

/** What the viewer can do to the job as a whole: assign it, claim it, reopen it, share it, or go to its card. */
function HeaderActions({ ticket, viewer, canAssign, canReopen }: {
  ticket: Ticket;
  viewer: PanelViewer;
  canAssign: boolean;
  canReopen: boolean;
}) {
  const role = useRole();
  const navigate = useNavigate();
  const jobs = useClaim();
  const [reopening, setReopening] = useState(false);

  const claim = viewer === 'technician' && canClaim(ticket);

  function copyLink() {
    const link = `${window.location.origin}${ROLE_BASE[role ?? 'user']}/jobs/${ticket.id}`;
    navigator.clipboard.writeText(link).then(() => toast.success('Link copied.'), () => toast.error('Could not copy the link.'));
  }

  return (
    <>
      {canAssign && viewer === 'supervisor' && <AssignButton ticket={ticket} />}
      {claim && (
        <Button size="sm" className="h-7.5 text-detail" disabled={jobs.busy.has(ticket.id)} onClick={() => jobs.claim(ticket)}>
          {jobs.busy.has(ticket.id) ? 'Claiming…' : 'Claim'}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-8" aria-label="More actions"><MoreHorizontal /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={copyLink}><Link2 />Copy link</DropdownMenuItem>
          {viewer === 'requester' && ticket.job_card_no && (
            <DropdownMenuItem onSelect={() => navigate(cardHref(role ?? 'user', ticket.job_card_no!))}><ClipboardList />Open the job card</DropdownMenuItem>
          )}
          {canReopen && <DropdownMenuItem onSelect={() => setReopening(true)}><RotateCcw />Reopen</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>

      {reopening && <ReopenDialog job={ticket} onClose={() => setReopening(false)} />}
    </>
  );
}

/** Assigns or reassigns this one job, with its priority and a note, and offers to undo it. */
function AssignButton({ ticket }: { ticket: Ticket }) {
  const [open, setOpen] = useState(false);
  const { undo } = useBulkAssign();

  function done({ jobs: [job], assignee, undo_token: token, undo_seconds: seconds }: BulkResult) {
    setOpen(false);
    if (!job.ok) return toast.error(`${ticket.ticket_no} was not assigned. ${job.reason ?? ''}`.trim());
    toast.success(`${ticket.ticket_no} assigned to ${assignee.full_name}.`,
      token ? { duration: (seconds ?? 0) * 1000, action: { label: 'Undo', onClick: () => undo(token) } } : undefined);
  }

  const label = ticket.assigned_to ? 'Reassign' : 'Assign';
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant={ticket.assigned_to ? 'outline' : 'default'} size="sm" className="h-7.5 text-detail">{label}</Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label={`${label} ${ticket.ticket_no}`} className="w-80 p-4">
        <AssignForm jobs={[ticket]} stacked onResult={done} />
      </PopoverContent>
    </Popover>
  );
}

/** Every file on the job: photos as thumbnails, anything else as a link. */
function Photos({ attachments }: { attachments: TicketAttachmentRow[] }) {
  if (attachments.length === 0) return <p className="py-8 text-center text-ui text-text-muted">No photos yet.</p>;
  const files = attachments.filter((a) => !isPhoto(a));
  return (
    <div className="flex flex-col gap-3 pb-4.5">
      <div className="grid grid-cols-3 gap-2">
        {attachments.filter(isPhoto).map((p) => <Photo key={p.id} photo={p} className="h-24 w-full" />)}
      </div>
      {files.map((f) => (
        <a key={f.id} href={f.url} target="_blank" rel="noopener noreferrer" className="truncate text-ui text-link">{f.original_name}</a>
      ))}
    </div>
  );
}

/** Writes to the staff working log, with a photo if one is attached. */
function CommentBox({ ticket, onSent }: { ticket: Ticket; onSent: () => void }) {
  const me = useAuthStore((s) => s.user);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const addPhotos = useAddPhotos();

  async function send() {
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      await addComment(ticket.id, text);
      setBody('');
      onSent();
    } catch {
      toast.error('Could not send the comment.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn('sticky bottom-0 z-10 flex items-center gap-2 border-t border-divider bg-card py-3.5', GUTTER)}>
      <Avatar name={me?.full_name ?? ''} tone="you" className="size-7.5" />
      <Input
        aria-label="Comment"
        placeholder="Add a comment…"
        value={body}
        disabled={busy}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') send(); }}
        className="flex-1 rounded-full border-transparent bg-search"
      />
      <Button variant="ghost" size="icon" className="size-8" aria-label="Attach photo" onClick={() => fileInput.current?.click()}><Camera /></Button>
      <input ref={fileInput} type="file" accept="image/*" multiple hidden
        onChange={(e) => { addPhotos(ticket.id, Array.from(e.target.files ?? [])); e.target.value = ''; }} />
      <Button size="icon" className="size-8 rounded-full" aria-label="Send" disabled={!body.trim() || busy} onClick={send}><Send /></Button>
    </div>
  );
}
