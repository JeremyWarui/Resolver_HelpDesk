/**
 * Shared constants for the Resolver ticketing system
 */

import type { Ticket } from '@/types';

// Status display names.
//
// `pending` reads "On Hold" on every surface.
export const STATUS_LABELS: Record<Ticket['status'], string> = {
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

/**
 * A status is a round pill; a priority, a squarer one; a count, a bold one that hugs its figure; a label, a bold
 * one centred in the width its list gives it; a tag, a small round label beside a name.
 */
export const PILL_SHAPE = {
  status: 'h-6 rounded-full px-2.5 font-semibold',
  priority: 'h-5.5 rounded-full px-2.5 font-semibold',
  count: 'rounded-full px-2.25 py-0.5 font-bold',
  label: 'shrink-0 justify-center rounded-full px-2.5 py-0.75 leading-natural font-bold',
  tag: 'shrink-0 rounded-full px-2 py-px text-micro font-semibold',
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

// Matches `ALLOWED` in `apps/tickets/lifecycle.py`; change the two together. An open job is claimed, not moved.
const VALID_NEXT_STATUS: Partial<Record<Ticket['status'], Ticket['status'][]>> = {
  assigned: ['in_progress'],
  in_progress: ['pending', 'resolved'],
  pending: ['in_progress', 'resolved'],
};

/** Who is reading a job in the side panel: staff above the technician, the technician (or whoever holds it), whoever raised it, or the manager, who only reads. */
export type PanelViewer = 'supervisor' | 'technician' | 'requester' | 'reader';

export type PanelTab = 'update' | 'activity' | 'comments' | 'photos';

/**
 * What the job panel shows each viewer: its tabs, the person beside Where, and whether they can act.
 * Update shows only to the technician holding a live job.
 */
export const PANEL: Record<PanelViewer, { tabs: PanelTab[]; fact: 'technician' | 'requester'; acts: boolean }> = {
  supervisor: { tabs: ['activity', 'comments', 'photos'], fact: 'technician', acts: true },
  technician: { tabs: ['update', 'activity', 'comments', 'photos'], fact: 'requester', acts: true },
  requester: { tabs: ['activity', 'comments', 'photos'], fact: 'technician', acts: true },
  reader: { tabs: ['activity', 'comments', 'photos'], fact: 'technician', acts: false },
};

/** When the requester may read the comments. Matches the same name in `apps/tickets/models.py`. */
export const REQUESTER_COMMENT_STATUSES: Ticket['status'][] = ['pending', 'resolved'];

/** What a button that rates says. */
export const rateLabel = (fixes: number) => (fixes === 1 ? 'Rate this fix' : `Rate ${fixes} fixes`);

/** Resolved or closed: the work is done, rated or not. */
export const isDone = (t: Pick<Ticket, 'status'>) => t.status === 'resolved' || t.status === 'closed';

/** A technician has the job and it is not finished. */
export const HELD_STATUSES: Ticket['status'][] = ['assigned', 'in_progress', 'pending'];

/** Not finished and not withdrawn: it can still be assigned, worked and given a priority. */
export const isLive = (t: Pick<Ticket, 'status'>) => t.status === 'open' || HELD_STATUSES.includes(t.status);

/** Who a live job has been escalated to, or null. A finished job no longer counts. */
export function escalatedTo(t: Pick<Ticket, 'status' | 'current_level'>): 'hos' | 'hod' | null {
  return isLive(t) && (t.current_level === 'hos' || t.current_level === 'hod') ? t.current_level : null;
}

/** A move on the job panel's Update tab. */
export type UpdateAction = 'start' | 'hold' | 'resume' | 'reason' | 'resolve' | 'escalate';

/** A move on one job: one of the Update tab's, or a technician claiming open work. */
export type JobMove = UpdateAction | 'claim';

/** What a move on one job says once it has gone through. */
export const MOVED: Record<JobMove, (no: string) => string> = {
  claim: (no) => `${no} is yours, and in progress.`,
  start: (no) => `Started ${no}.`,
  hold: (no) => `${no} is on hold.`,
  reason: (no) => `${no}: reason updated.`,
  resume: (no) => `${no} resumed.`,
  resolve: (no) => `${no} resolved.`,
  escalate: (no) => `${no} escalated.`,
};

/** What each move on the Update tab is called. */
export const UPDATE_LABEL: Record<UpdateAction, string> = {
  start: 'Start', hold: 'Hold', resume: 'Resume', reason: 'Change reason', resolve: 'Resolve', escalate: 'Escalate',
};

/** What each move asks for in words; `level` is who an escalation goes to. */
export const PROMPT: Record<UpdateAction, (level: string) => string> = {
  start: () => '',
  hold: () => 'Details (optional)',
  reason: () => 'Details (optional)',
  resume: () => 'What changed (needed)',
  resolve: () => 'What was done (needed)',
  escalate: (level) => `Why it needs ${level} (needed)`,
};

/** Where a held job escalates to next; the HOD is the last level. */
export const NEXT_LEVEL: Partial<Record<NonNullable<Ticket['current_level']>, 'hos' | 'hod'>> = { technician: 'hos', hos: 'hod' };

/** What can be done to the job from where it stands: its next statuses, a new reason while held, and escalating while held. */
export function updateActions(ticket: Ticket): UpdateAction[] {
  const actions = (VALID_NEXT_STATUS[ticket.status] ?? []).map((to): UpdateAction =>
    to === 'pending' ? 'hold' : to === 'resolved' ? 'resolve' : ticket.status === 'pending' ? 'resume' : 'start');
  if (ticket.status === 'pending') actions.splice(1, 0, 'reason');
  if (ticket.status !== 'assigned' && NEXT_LEVEL[ticket.current_level ?? 'technician']) actions.push('escalate');
  return actions;
}

/** The move the Update tab opens on: Resolve where it is offered, the most common, else the first. */
export const defaultUpdateAction = (actions: UpdateAction[]): UpdateAction =>
  (actions.includes('resolve') ? 'resolve' : actions[0]);
