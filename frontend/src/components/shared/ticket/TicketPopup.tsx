import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Link2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popup } from '@/components/layout/Popup';
import { LoadFailed, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { Pill } from '@/components/shared/ticket/Pill';
import { AssignActions, ReopenAction, RequesterActions, WorkActions } from '@/components/shared/ticket/TicketActions';
import { TicketComments } from '@/components/shared/ticket/TicketComments';
import { TicketDetails } from '@/components/shared/ticket/TicketDetails';
import { TicketHistory } from '@/components/shared/ticket/TicketHistory';
import { cardHref } from '@/constants/roleNav';
import { ROLE_BASE } from '@/constants/roles';
import { REQUESTER_COMMENT_STATUSES, isDone, isLive } from '@/constants/tickets';
import { canClaim, useQuickMove } from '@/hooks/tickets/useQuickMove';
import { useTicketDetail } from '@/hooks/tickets/useTicketDetail';
import { useCanAssign, useRole } from '@/lib/auth/permissions';
import { useAuthStore } from '@/stores/authStore';
import type { Ticket } from '@/types';

/** One ticket, over the page: what it says and its comments on the left, what the reader can do and what happened on the right. */
export function TicketPopup({ ticketId, list, onOpen, onClose }: {
  ticketId: number;
  /** The ids on the list it was opened from, to step through. */
  list: number[];
  onOpen: (id: number) => void;
  onClose: () => void;
}) {
  const { ticket, loading, missing, retry } = useTicketDetail(ticketId);
  const me = useAuthStore((s) => s.user?.id);
  const role = useRole() ?? 'user';
  const canAssign = useCanAssign();
  const { quickMove, busy } = useQuickMove();
  const close = <Button variant="outline" onClick={onClose}>Close</Button>;

  if (!ticket) {
    return (
      <Popup shape="small" title={loading ? 'Loading' : missing ? 'Ticket not found' : 'Ticket not loaded'} onClose={onClose} footer={close}>
        {loading ? <SkeletonRows label="Loading the ticket…" /> : !missing ? <LoadFailed title="Could not load the ticket" retry={retry} /> : <p>It may not exist, or it is outside what you can open.</p>}
      </Popup>
    );
  }

  // Staff who raised a ticket in their own scope still work it as staff; the server says which.
  const own = ticket.raised_by.id === me;
  const asRequester = ticket.viewer_is_requester ?? own;
  const mine = ticket.assigned_to?.id === me;
  const title = ticket.service_item;
  const sub = (
    <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      {own && ticket.job_card_no ? <Link to={cardHref(role, ticket.job_card_no)} className="hover:underline">{ticket.ticket_no}</Link> : ticket.ticket_no}
      <Pill tone={ticket.status} />
      {ticket.is_breaching && !asRequester && <Pill tone="overdue" />}
      {isLive(ticket) && <Pill level={ticket.current_level} />}
      <CopyLink path={`${ROLE_BASE[role]}/jobs/${ticket.id}`} />
    </span>
  );

  if (role === 'technician' && !asRequester && canClaim(ticket)) {
    return (
      <Popup shape="medium" title={title} sub={sub} onClose={onClose}
        footer={<>{close}<Button disabled={busy.has(ticket.id)} onClick={() => quickMove(ticket, 'claim')}>Claim</Button></>}>
        <TicketDetails ticket={ticket} />
      </Popup>
    );
  }

  const assigns = canAssign && !asRequester;
  const reads = !asRequester || REQUESTER_COMMENT_STATUSES.includes(ticket.status);
  const writes = !asRequester && (mine || assigns) && ticket.assigned_to != null && !['closed', 'cancelled'].includes(ticket.status);
  const at = list.indexOf(ticket.id);

  return (
    <Popup shape="job" bare title={title} sub={sub} onClose={onClose} footer={at < 0 ? close : (
      <>
        <Button variant="outline" disabled={at === 0} onClick={() => onOpen(list[at - 1])}>Previous</Button>
        <span className="flex-1 text-center text-sm text-text-muted">{mine ? 'Job' : 'Ticket'} {at + 1} of {list.length}</span>
        <Button variant="outline" disabled={at === list.length - 1} onClick={() => onOpen(list[at + 1])}>Next</Button>
      </>
    )}>
      <div key={ticket.id} className="grid min-h-0 flex-auto grid-cols-[minmax(0,1fr)_320px] grid-rows-[minmax(0,1fr)] max-md:flex max-md:flex-col max-md:overflow-y-auto">
        <div role="group" aria-label="Details and comments" tabIndex={0} className="min-h-0 overflow-y-auto px-5 py-4.5 focus-visible:outline-offset-[-3px] max-md:contents">
          <div className="max-md:shrink-0 max-md:p-4"><TicketDetails ticket={ticket} people={!mine} stage={photoStage(ticket, { own, mine })} /></div>
          {reads && <TicketComments ticket={ticket} writes={writes} />}
        </div>
        <div className="flex min-h-0 flex-col gap-2 overflow-y-auto border-l border-card-border bg-row-group px-5 py-4.5 *:shrink-0 max-md:order-1 max-md:shrink-0 max-md:overflow-visible max-md:border-t max-md:border-l-0 max-md:p-4">
          {mine && <WorkActions ticket={ticket} />}
          {assigns && !mine && isLive(ticket) && <AssignActions ticket={ticket} />}
          {own && <RequesterActions ticket={ticket} />}
          {(own || assigns) && isDone(ticket) && ticket.rating == null && <ReopenAction ticket={ticket} />}
          <TicketHistory ticketId={ticket.id} />
        </div>
      </div>
    </Popup>
  );
}

/** When a photo added now was taken: after the work by its technician, before it by whoever reported it. */
function photoStage(ticket: Ticket, { own, mine }: { own: boolean; mine: boolean }) {
  if (mine && ticket.status !== 'closed') return 'after';
  return own && ticket.status === 'open' ? 'before' : undefined;
}

function CopyLink({ path }: { path: string }) {
  const copy = () => navigator.clipboard.writeText(window.location.origin + path).then(() => toast.success('Link copied.'), () => toast.error('Could not copy the link.'));
  return <button type="button" onClick={copy} aria-label="Copy link" title="Copy link" className="inline-flex size-7 items-center justify-center rounded-md hover:bg-subtle"><Link2 className="size-4" /></button>;
}
