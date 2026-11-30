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
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { TabBar } from '@/components/shared/data/TabBar';
import { EmptyState } from '@/components/shared/feedback/EmptyState';
import { ConfirmDialog } from '@/components/shared/feedback/ConfirmDialog';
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
import {
  useTicketAttachments, useTicketComments, useTicketDetail, useTicketInvalidate, useTicketTimeline,
} from '@/hooks/tickets/useTicketDetail';
import { useCardJobs } from '@/hooks/tickets/useCardTotals';
import { useTickets } from '@/hooks/tickets/useTickets';
import { oneTapAction, useJobActions } from '@/hooks/tickets/useJobActions';
import { useBulkAssign } from '@/hooks/tickets/useBulkAssign';
import { useFitTechnicians } from '@/hooks/useTechnicians';
import { usePermissions, useRole } from '@/lib/auth/permissions';
import { addComment, isPhoto, reopenTicket, uploadAttachments, type TicketAttachmentRow } from '@/lib/api/tickets';
import { useAuthStore } from '@/stores/authStore';
import { ROLE_BASE } from '@/constants/roles';
import { HELD_STATUSES, PANEL, REQUESTER_COMMENT_STATUSES, type PanelTab, type PanelViewer, type UpdateAction } from '@/constants/tickets';
import { formatPhoneLocal } from '@/utils/phone';
import type { Ticket } from '@/types';

const TAB_LABEL: Record<PanelTab, string> = { update: 'Update', activity: 'Activity', comments: 'Comments', photos: 'Photos' };

const SETTLED: Ticket['status'][] = ['resolved', 'closed'];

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
        <div className="flex flex-col gap-3 p-4.5" aria-busy>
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
  const { canAssignTicket, canReopenTicket } = usePermissions();
  const invalidate = useTicketInvalidate();

  // Staff who raised a job in their own scope still work it as staff; the server says which.
  const asRequester = ticket.viewer_is_requester ?? ticket.raised_by?.id === me?.id;
  const mine = me != null && ticket.assigned_to?.id === me.id;
  // Whoever holds the job works it, whatever their role; a supervisor watches and reassigns; the manager reads.
  const viewer: PanelViewer = asRequester ? 'requester'
    : mine || role === 'technician' ? 'technician'
    : role === 'manager' ? 'reader' : 'supervisor';
  const live = HELD_STATUSES.includes(ticket.status);
  const canMove = live && viewer === 'technician' && mine;
  // Comments open once someone holds the job and close with it; among technicians only the assignee posts.
  const canComment = PANEL[viewer].acts && viewer !== 'requester' && ticket.assigned_to != null && ticket.status !== 'closed'
    && (viewer !== 'technician' || mine);
  const readsComments = viewer !== 'requester' || REQUESTER_COMMENT_STATUSES.includes(ticket.status);

  const { events, loading: eventsLoading } = useTicketTimeline(ticket.id);
  const { attachments } = useTicketAttachments(ticket.id);
  const { comments, loading: commentsLoading } = useTicketComments(readsComments ? ticket.id : null);

  // The card's jobs, or for a technician those on it that are theirs.
  const { jobs: cardJobs } = useCardJobs(ticket.job_card_no, asRequester);
  const forYou = viewer === 'technician' && mine;
  const siblings = forYou ? cardJobs.filter((t) => t.assigned_to?.id === me?.id) : cardJobs;
  const at = siblings.findIndex((t) => t.id === ticket.id);
  const prev = at > 0 ? siblings[at - 1] : undefined;
  const nextSibling = at >= 0 ? siblings[at + 1] : undefined;
  // Resolve & next goes on to the viewer's next job still to finish: on this card first, after this
  // one and then from its start; with none left on it, the next of their active jobs in My Jobs' order.
  const workable = (t: Ticket) => t.id !== ticket.id && HELD_STATUSES.includes(t.status);
  const onCard = at >= 0 ? [...siblings.slice(at + 1), ...siblings.slice(0, at)].find(workable) : undefined;
  const { tickets: active } = useTickets({ assigned_to: me?.id, status: 'active', page_size: 100 }, !forYou || !me || !!onCard);
  const here = active.findIndex((t) => t.id === ticket.id);
  const toFinish = onCard ?? [...active.slice(here + 1), ...active.slice(0, Math.max(here, 0))].find(workable);

  const tabs = PANEL[viewer].tabs.filter((t) => (t === 'update' ? canMove : t === 'comments' ? readsComments : true));
  const [chosenTab, setTab] = useState<PanelTab>(tabs[0]);
  const tab = tabs.includes(chosenTab) ? chosenTab : tabs[0];
  const counts: Partial<Record<PanelTab, number>> = { comments: comments.length, photos: attachments.length };

  const where = [ticket.location?.facility?.name ?? ticket.facility, ticket.location?.detail ?? ticket.location_detail].filter(Boolean).join(' · ');

  return (
    <>
      <header className="flex flex-col gap-2.5 px-4.5 py-3.5">
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-xs text-text-body">{ticket.ticket_no}</span>
          {at >= 0 && siblings.length > 1 && (
            <span className="text-xs text-text-muted">· job {at + 1} of {siblings.length}{forYou ? ' for you' : ''}</span>
          )}
          <span className="flex-1" />
          {PANEL[viewer].acts && (
            <>
              <HeaderActions ticket={ticket} viewer={viewer} canAssign={canAssignTicket && (ticket.status === 'open' || live)}
                canReopen={canReopenTicket && asRequester && SETTLED.includes(ticket.status)} />
              <span aria-hidden className="mx-0.5 h-4.5 w-px bg-chip-border" />
            </>
          )}
          <Button variant="ghost" size="icon" className="size-8" aria-label="Previous job" disabled={!prev} onClick={() => prev && onOpen(prev.id)}><ChevronLeft /></Button>
          <Button variant="ghost" size="icon" className="size-8" aria-label="Next job" disabled={!nextSibling} onClick={() => nextSibling && onOpen(nextSibling.id)}><ChevronRight /></Button>
          <Button variant="ghost" size="icon" className="size-8" aria-label="Close" onClick={onClose}><X /></Button>
        </div>
        <div className="flex flex-col gap-2">
          <h2 id={titleId} className="text-xl leading-natural font-extrabold tracking-[-0.02em]">
            {ticket.service_item?.name ?? ticket.description}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={ticket.status} />
            <Pill priority={ticket.priority} />
            <TradeBadge code={ticket.trade?.code} name={ticket.trade?.name} />
            <Pill level={ticket.current_level} />
          </div>
        </div>
      </header>

      {viewer === 'requester' && ticket.status === 'resolved' && !ticket.feedback && (
        <section aria-label="Rate this fix" className="mx-4.5 mb-3 flex items-center gap-3 rounded-lg border border-divider bg-row-group px-3.5 py-3">
          <div className="flex flex-1 flex-col gap-0.5">
            <span className="text-ui font-semibold">Rate this fix</span>
            <span className="text-detail text-text-muted">Rating it closes the job. A comment is optional.</span>
          </div>
          <RateJobs jobs={[ticket]} stars="lg" />
        </section>
      )}

      <div className="flex flex-col gap-3 px-4.5 pt-1.5">
        <ProgressSteps ticket={ticket} events={events} />
        <TargetLine ticket={ticket} />
      </div>

      <dl className="mx-4.5 mt-4 mb-1 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-divider pt-3.5">
        <Fact label="Where" value={where || ticket.requester_campus?.name || '—'} />
        {PANEL[viewer].fact === 'requester' ? (
          <Fact label="Requester" value={<>
            {ticket.raised_by?.full_name}
            {ticket.contact_phone && <> · <a href={`tel:${ticket.contact_phone}`} className="text-link" title={formatPhoneLocal(ticket.contact_phone)}>Call</a></>}
          </>} />
        ) : (
          <Fact label="Technician" value={ticket.assigned_to?.full_name ?? <span className="text-text-muted">Unassigned</span>} />
        )}
      </dl>

      <TabBar
        className="mt-3.5"
        label="Job"
        panelId="job-panel-tab"
        active={tab}
        onSelect={setTab}
        tabs={tabs.map((key) => ({ key, label: TAB_LABEL[key], count: counts[key] }))}
      />

      <div id="job-panel-tab" role="tabpanel" aria-labelledby={`job-panel-tab-tab-${tab}`} className="flex min-h-0 flex-1 flex-col">
        {tab === 'update' ? (
          <UpdateTab ticket={ticket} me={me?.id} photos={attachments} next={toFinish} initial={initial} onNext={onOpen} />
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-4.5 pt-4.5">
              {tab === 'activity' && (
                <ActivityList ticket={ticket} events={events} photos={attachments} me={me?.id} cardSize={cardJobs.length} loading={eventsLoading} />
              )}
              {tab === 'comments' && <CommentList ticket={ticket} comments={comments} me={me?.id} loading={commentsLoading} />}
              {tab === 'photos' && <Photos attachments={attachments} />}
            </div>
            {canComment && <CommentBox ticket={ticket} onSent={() => { invalidate(ticket.id); setTab('comments'); }} />}
          </>
        )}
      </div>
    </>
  );
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="truncate text-ui font-medium">{value}</dd>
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
  const me = useAuthStore((s) => s.user);
  const role = useRole();
  const navigate = useNavigate();
  const jobs = useJobActions();
  const [reopening, setReopening] = useState(false);
  const [busy, setBusy] = useState(false);
  const invalidate = useTicketInvalidate();

  const claim = viewer === 'technician' && oneTapAction(ticket, me?.id) === 'claim';

  async function reopen() {
    setBusy(true);
    try {
      await reopenTicket(ticket.id);
      toast.info(`${ticket.ticket_no} reopened.`);
      setReopening(false);
    } catch {
      toast.error('Could not reopen it. Please try again.');
    } finally {
      invalidate(ticket.id);
      setBusy(false);
    }
  }

  function copyLink() {
    const link = `${window.location.origin}${ROLE_BASE[role ?? 'user']}/jobs/${ticket.id}`;
    navigator.clipboard.writeText(link).then(() => toast.success('Link copied.'), () => toast.error('Could not copy the link.'));
  }

  return (
    <>
      {canAssign && viewer === 'supervisor' && <AssignMenu ticket={ticket} />}
      {claim && (
        <Button size="sm" className="h-7.5 text-detail" disabled={jobs.busy.has(ticket.id)} onClick={() => jobs.run(ticket, 'claim')}>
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
            <DropdownMenuItem onSelect={() => navigate(`${ROLE_BASE[role ?? 'user']}/cards/${ticket.job_card_no}`)}><ClipboardList />Open the job card</DropdownMenuItem>
          )}
          {canReopen && <DropdownMenuItem onSelect={() => setReopening(true)}><RotateCcw />Reopen</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>

      <ConfirmDialog
        open={reopening}
        onOpenChange={(open) => !open && setReopening(false)}
        title="Reopen this job"
        description="It goes back to the queue, unassigned, with a fresh clock."
        confirmLabel="Reopen"
        onConfirm={reopen}
        loading={busy}
      />
    </>
  );
}

/** Assign or reassign this one job to a technician who covers its trade at its campus. */
function AssignMenu({ ticket }: { ticket: Ticket }) {
  const [open, setOpen] = useState(false);
  const fit = useFitTechnicians(open ? [ticket] : []);
  const { assign, busy } = useBulkAssign();

  async function pick(tech: { id: number; full_name: string }) {
    const result = await assign({ jobs: [ticket], assignee: tech });
    const job = result.jobs[0];
    if (job.ok) toast.success(`${ticket.ticket_no} assigned to ${tech.full_name}.`);
    else toast.error(`${ticket.ticket_no} was not assigned. ${job.reason ?? ''}`.trim());
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-7.5 text-detail" disabled={busy}>
          {ticket.assigned_to ? 'Reassign' : 'Assign'}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Assign to</DropdownMenuLabel>
        {fit.length === 0 && <DropdownMenuItem disabled>Nobody covers this trade here</DropdownMenuItem>}
        {fit.filter((t) => t.id !== ticket.assigned_to?.id).map((t) => (
          <DropdownMenuItem key={t.id} onSelect={() => pick(t)}>
            {t.full_name}{t.active != null && <span className="text-text-muted"> · {t.active} active</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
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
  const invalidate = useTicketInvalidate();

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

  async function attach(files: File[]) {
    if (!files.length) return;
    try {
      await uploadAttachments(ticket.id, files);
      toast.success(files.length === 1 ? 'Photo added.' : `${files.length} photos added.`);
    } catch {
      toast.error('Could not add the photo.');
    } finally {
      invalidate(ticket.id);
    }
  }

  return (
    <div className="flex items-center gap-2 border-t border-divider px-3.5 py-2.5">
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
        onChange={(e) => { attach(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
      <Button size="icon" className="size-8 rounded-full" aria-label="Send" disabled={!body.trim() || busy} onClick={send}><Send /></Button>
    </div>
  );
}
