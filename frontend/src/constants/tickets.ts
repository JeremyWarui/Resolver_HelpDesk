/**
 * Shared constants for the Resolver ticketing system
 */

import type { Ticket } from '@/types';

// Status display names.
//
// `pending` reads "On Hold" on every surface.
const STATUS_LABELS: Record<Ticket['status'], string> = {
  open: 'Unassigned',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  pending: 'On Hold',
  resolved: 'Resolved',
  closed: 'Closed',
  cancelled: 'Cancelled',
};

/** Every pill's colours and shape: the seven statuses, Overdue, and the four
 *  priorities. `Pill` is the only reader. */
export type PillTone = Ticket['status'] | 'overdue' | 'low' | 'medium' | 'high' | 'critical';

/** A priority is a little lower than a status. */
export const PILL_SHAPE = {
  status: 'h-6 rounded-full px-2.5 font-semibold',
  priority: 'h-5.5 rounded-full px-2.5 font-semibold',
} as const;

/** `colours` are the background and text classes. */
export const PILL: Record<PillTone, { label: string; shape: keyof typeof PILL_SHAPE; colours: string }> = {
  open:        { label: STATUS_LABELS.open,        shape: 'status', colours: 'bg-pill-open-bg text-pill-open' },
  assigned:    { label: STATUS_LABELS.assigned,    shape: 'status', colours: 'bg-pill-assigned-bg text-pill-assigned' },
  in_progress: { label: STATUS_LABELS.in_progress, shape: 'status', colours: 'bg-pill-progress-bg text-pill-progress' },
  pending:     { label: STATUS_LABELS.pending,     shape: 'status', colours: 'bg-pill-hold-bg text-pill-hold' },
  resolved:    { label: STATUS_LABELS.resolved,    shape: 'status', colours: 'bg-pill-resolved-bg text-pill-resolved' },
  closed:      { label: STATUS_LABELS.closed,      shape: 'status', colours: 'bg-pill-closed-bg text-pill-closed' },
  cancelled:   { label: STATUS_LABELS.cancelled,   shape: 'status', colours: 'bg-pill-closed-bg text-pill-closed' },
  overdue:     { label: 'Overdue',  shape: 'status', colours: 'bg-pill-overdue-bg text-pill-overdue' },
  low:         { label: 'Low',      shape: 'priority', colours: 'bg-pill-low-bg text-pill-low' },
  medium:      { label: 'Medium',   shape: 'priority', colours: 'bg-pill-medium-bg text-pill-medium' },
  high:        { label: 'High',     shape: 'priority', colours: 'bg-pill-high-bg text-pill-high' },
  critical:    { label: 'Critical', shape: 'priority', colours: 'bg-pill-critical-bg text-pill-critical' },
};

/** A priority's pill, by its server name; a name the map lacks wears Low's colours. */
export function priorityTone(name: string): PillTone {
  const key = name.toLowerCase();
  return key === 'medium' || key === 'high' || key === 'critical' ? key : 'low';
}

// The hold vocabulary is not declared here. It is defined in
// `apps/tickets/models.py` and arrives with `GET /tickets/filter-options/`;
// read it with `useTicketFilterOptions()`.

/** When the requester may read the comments. Matches the same name in `apps/tickets/models.py`. */
export const REQUESTER_COMMENT_STATUSES: Ticket['status'][] = ['pending', 'resolved'];

/** Resolved or closed: the work is done, rated or not. */
export const isDone = (t: Pick<Ticket, 'status'>) => t.status === 'resolved' || t.status === 'closed';

/** A technician has the job and it is not finished. */
const HELD_STATUSES: Ticket['status'][] = ['assigned', 'in_progress', 'pending'];

/** Not finished and not withdrawn: it can still be assigned, worked and given a priority. */
export const isLive = (t: Pick<Ticket, 'status'>) => t.status === 'open' || HELD_STATUSES.includes(t.status);

/** Who a live job has been escalated to, or null. A finished job no longer counts. */
export function escalatedTo(t: Pick<Ticket, 'status' | 'current_level'>): 'hos' | 'hod' | null {
  return isLive(t) && (t.current_level === 'hos' || t.current_level === 'hod') ? t.current_level : null;
}

/** A move a technician makes on one job. */
export type JobMove = 'claim' | 'start' | 'resume' | 'hold' | 'resolve' | 'escalate';

/** A job's next step from where it stands. Follows `ALLOWED` in `apps/tickets/lifecycle.py`; change the two together. */
export const NEXT_MOVE: Partial<Record<Ticket['status'], 'claim' | 'start' | 'resume' | 'resolve'>> = {
  open: 'claim', assigned: 'start', pending: 'resume', in_progress: 'resolve',
};

export const MOVE_LABEL = { claim: 'Claim', start: 'Start', resume: 'Resume', resolve: 'Resolve' } as const;

/** What a move on one job says once it has gone through. */
export const MOVED: Record<JobMove, (no: string) => string> = {
  claim: (no) => `${no} is yours, and in progress.`,
  start: (no) => `Started ${no}.`,
  hold: (no) => `${no} is on hold.`,
  resume: (no) => `${no} resumed.`,
  resolve: (no) => `${no} resolved.`,
  escalate: (no) => `${no} escalated.`,
};

/** Where a job escalates to next; the HOD is the last level. */
export const NEXT_LEVEL: Partial<Record<NonNullable<Ticket['current_level']>, 'hos' | 'hod'>> = { technician: 'hos', hos: 'hod' };
