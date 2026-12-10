import apiClient, { fetchAll, type Page } from './client';
import type { JobMove } from '@/constants/tickets';
import type {
  AssignedUser,
  BulkResult,
  EscalationMove,
  EscalationRun,
  EscalationStatus,
  Ticket,
  CreateJobCardPayload,
  CreatedJobCard,
  TicketsParams,
  TicketTimelineEvent,
} from '@/types';

interface TicketLog {
  id: number;
  actor: AssignedUser | null;
  event_type: TicketTimelineEvent['event_type'];
  from_value: string;
  to_value: string;
  reason: string;
  level_user: AssignedUser | null;
  created_at: string;
}

export interface TicketComment {
  id: number;
  author: AssignedUser;
  body: string;
  created_at: string;
}

// ── List & detail ─────────────────────────────────────────────────────────────

export async function getTickets(params?: TicketsParams): Promise<Page<Ticket>> {
  const { data } = await apiClient.get<Page<Ticket>>('/tickets/', { params });
  return data;
}

// ── Scoped filter options ───────────────────────────────────────────────────

export interface TicketFilterOption {
  id: number;
  name: string;
}

/** A hold reason, as the server defines it. */
export interface PendingReasonOption {
  value: string;
  label: string;
}

interface TicketFilterOptions {
  trades: TicketFilterOption[];
  /** The hold vocabulary, served here so the client keeps no copy of its own. */
  pending_reasons: PendingReasonOption[];
}

/** The trades the caller's tickets are in, for the table's trade filter, and the hold reasons. */
export async function getTicketFilterOptions(): Promise<TicketFilterOptions> {
  const { data } = await apiClient.get<TicketFilterOptions>('/tickets/filter-options/');
  return data;
}

export async function getTicketById(id: number): Promise<Ticket> {
  const { data } = await apiClient.get<Ticket>(`/tickets/${id}/`);
  return data;
}

// ── Create ────────────────────────────────────────────────────────────────────

/** Raise several jobs on one job card. Each job is a ticket routed on its own. */
export async function createJobCard(payload: CreateJobCardPayload): Promise<CreatedJobCard> {
  const { data } = await apiClient.post<CreatedJobCard>('/job-cards/', payload);
  return data;
}

/** More jobs on a card already sent, numbered on after its last; answered as a new card is. */
export async function addJobsToCard(cardNo: string, payload: CreateJobCardPayload): Promise<CreatedJobCard> {
  const { data } = await apiClient.post<CreatedJobCard>(`/job-cards/${cardNo}/jobs/`, payload);
  return data;
}

// ── Actions ───────────────────────────────────────────────────────────────────

/** Several jobs to one technician; `holder` is who had each when the table showed it. */
export async function bulkAssign(payload: {
  jobs: { id: number; holder: number | null }[];
  assigned_to: number;
  priority?: number;
  note?: string;
  force?: boolean;
}): Promise<BulkResult> {
  const { data } = await apiClient.post<BulkResult>('/tickets/bulk-assign/', payload);
  return data;
}

/** Puts back every job a bulk assign moved, while its window is open. All or nothing. */
export async function undoBulkAssign(token: string): Promise<void> {
  await apiClient.post('/tickets/bulk-assign/undo/', { token });
}

// ── Moving a job on ──────────────────────────────────────────────────────────

/** A status change; `pendingReason` is required by the server when `status` is 'pending'. */
async function setStatus(id: number, status: Ticket['status'], reason: string, pendingReason = '', pendingReasonNote = ''): Promise<void> {
  await apiClient.post(`/tickets/${id}/status/`, {
    status,
    reason,
    pending_reason: pendingReason,
    pending_reason_note: pendingReasonNote,
  });
}

/** One move on one job: `words` is what was written with it, `reason` a hold's reason code. */
export async function moveJob(id: number, move: JobMove, { words = '', reason = '' }: { words?: string; reason?: string } = {}): Promise<void> {
  switch (move) {
    case 'claim': await apiClient.post(`/tickets/${id}/claim/`); return;
    case 'start': return setStatus(id, 'in_progress', 'Started work');
    case 'hold': return setStatus(id, 'pending', words, reason, words);
    case 'reason': return setStatus(id, 'pending', '', reason, words);
    case 'resume': return setStatus(id, 'in_progress', words);
    case 'resolve': return setStatus(id, 'resolved', words);
    case 'escalate': await apiClient.post(`/tickets/${id}/escalate/`, { note: words }); return;
  }
}

/** Reopening restarts the job at 'open': unassigned, on a fresh clock. */
export function reopenTicket(id: number): Promise<void> {
  return setStatus(id, 'open', '');
}

/** The requester withdraws a job nobody has been assigned yet, saying why if they like. */
export async function cancelJob(id: number, note: string): Promise<void> {
  await apiClient.post(`/tickets/${id}/cancel/`, { note });
}

// ── Comments ──────────────────────────────────────────────────────────────────

export async function getComments(ticketId: number): Promise<Page<TicketComment>> {
  const { data } = await apiClient.get<Page<TicketComment>>(`/tickets/${ticketId}/comments/`);
  return data;
}

export async function addComment(
  ticketId: number,
  body: string
): Promise<TicketComment> {
  const { data } = await apiClient.post<TicketComment>(
    `/tickets/${ticketId}/comments/`,
    { body }
  );
  return data;
}

// ── Feedback ──────────────────────────────────────────────────────────────────

/** Rates a job; rating a resolved job closes it. */
export async function addFeedback(ticketId: number, rating: number, comment?: string): Promise<void> {
  await apiClient.post(`/tickets/${ticketId}/feedback/`, { rating, comment });
}

// ── Timeline ─────────────────────────────────────────────────────────────────

/** The ticket's whole trail, newest first. Comments are their own thread; each has its `comment_added` row here. */
export async function getTicketTimeline(ticketId: number): Promise<TicketTimelineEvent[]> {
  const logs = await fetchAll<TicketLog>(`/tickets/${ticketId}/logs/`);
  return logs.map((log) => ({
    id: `log-${log.id}`,
    event_type: log.event_type,
    actor: log.actor ?? undefined,
    // The words someone wrote; from and to hold raw values such as statuses.
    note: log.reason || undefined,
    data: { from: log.from_value, to: log.to_value, level_user: log.level_user },
    created_at: log.created_at,
  }));
}

// ── Attachments ───────────────────────────────────────────────────────────────

export interface TicketAttachmentRow {
  id: number;
  original_name: string;
  mime_type: string;
  url: string;
  created_at: string;
  /** Taken before the work or after it; null when the upload did not say. */
  stage: PhotoStage | null;
}

export type PhotoStage = 'before' | 'after';

/** Whether an attachment is a photo, rather than a document. */
export const isPhoto = (a: Pick<TicketAttachmentRow, 'mime_type'>) => a.mime_type.startsWith('image/');

export async function getAttachments(ticketId: number): Promise<TicketAttachmentRow[]> {
  const { data } = await apiClient.get<TicketAttachmentRow[]>(`/tickets/${ticketId}/attachments/`);
  return Array.isArray(data) ? data : [];
}

export async function uploadAttachments(ticketId: number, files: File[], stage?: PhotoStage): Promise<void> {
  const formData = new FormData();
  files.forEach((f) => formData.append('files', f));
  if (stage) formData.append('stage', stage);
  await apiClient.post(`/tickets/${ticketId}/attachments/`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
}

/** A rated ticket, as the Feedback tab lists it. Scoped server-side. */
export interface TicketFeedbackRow {
  id: number;
  ticket_no: string;
  service_item: string;
  assigned_to: AssignedUser | null;
  /** Who gave the rating, by name. */
  requester: string;
  /** Where the job was; empty when it named no facility. */
  facility: string;
  rating: number;
  comment: string;
  /** When it was rated. */
  created_at: string;
}

/** A fixed span of rating dates, as ISO strings. Fixed so pages cannot drift. */
export interface FeedbackWindow {
  date_from: string;
  date_to: string;
}

/** One page of the window's ratings, newest first; `stars` narrows to those stars. */
export async function getFeedback(
  window: FeedbackWindow,
  stars: number[] | null,
  commented = false,
): Promise<Page<TicketFeedbackRow>> {
  const { data } = await apiClient.get<Page<TicketFeedbackRow>>('/tickets/feedback/', {
    params: { ...window, ...(stars?.length ? { rating: stars.join(',') } : {}), ...(commented ? { commented: 1 } : {}) },
  });
  return data;
}

/** One technician's ratings in the period. */
export interface TechnicianRating {
  id: number;
  full_name: string;
  trade: string;
  count: number;
  average: number;
  /** How many ratings gave one star, two, and so on up to five. */
  stars: [number, number, number, number, number];
  /** One or two stars. */
  low: number;
}

/** The period's figures, over every rating in it. */
export interface FeedbackSummary {
  count: number;
  average: number | null;
  commented: number;
  /** Five stars down to one, always all five. */
  stars: { stars: number; count: number }[];
  /** Of the jobs resolved in the period, the percentage rated since; absent for a technician. */
  rated_pct?: number | null;
  /** Resolved jobs not yet rated, now, and how many whole days the oldest has waited; absent for a technician. */
  waiting?: { count: number; oldest_days: number | null };
  /** A row per technician in scope; absent for a technician, who reads only their own. */
  technicians?: TechnicianRating[];
  /** A technician's only: each of their trades' average over everyone in it, to set their own against. */
  trades?: { trade: string; average: number; count: number }[];
}

export async function getFeedbackSummary(window: FeedbackWindow): Promise<FeedbackSummary> {
  const { data } = await apiClient.get<FeedbackSummary>('/tickets/feedback/summary/', {
    params: window,
  });
  return data;
}

/** Whether the scheduled escalation check is alive, what it would move now, and recent runs. Admin only. */
export async function getEscalationStatus(): Promise<EscalationStatus> {
  const { data } = await apiClient.get<EscalationStatus>('/escalations/');
  return data;
}

/** Every ticket the escalation check would move now. Writes nothing. Admin only. */
export async function previewEscalations(): Promise<{ count: number; tickets: EscalationMove[] }> {
  const { data } = await apiClient.get('/escalations/preview/');
  return data;
}

/** Run the escalation check now, as the schedule would. Admin only. */
export async function runEscalations(): Promise<EscalationRun> {
  const { data } = await apiClient.post<EscalationRun>('/escalations/run/');
  return data;
}

/** One technician among the lowest rated, for the ratings by section. */
export interface LowTechnician { id: number; full_name: string; trade: string; campus: string; average: number; count: number; low: number }

/** Average stars by section and campus over a period, for the admin and manager (R2); the period is taken as `/analytics/` takes it. */
export interface SectionRatings {
  /** "July to September". */
  period_label: string;
  average: number | null;
  count: number;
  /** The highest trade across campuses, of those with `enough` ratings. */
  best: { trade: string; average: number } | null;
  /** The lowest section at one campus, of those with `enough` ratings. */
  worst: { trade: string; campus: string; average: number; count: number } | null;
  waiting: { count: number; campuses: number };
  campuses: { id: number; name: string }[];
  /** A row per trade: its average and count at each campus, in `campuses` order, null with no rated job there. */
  rows: { trade: { id: number; name: string; code: string }; cells: ({ average: number; count: number } | null)[]; average: number | null; count: number }[];
  /** Technicians averaging under `below`, lowest first. */
  below: number;
  /** The ratings a section needs before its average is coloured or named. */
  enough: number;
  low_technicians: LowTechnician[];
}

export async function getSectionRatings(params: { days?: number; fy?: number; quarter?: number }): Promise<SectionRatings> {
  const { data } = await apiClient.get<SectionRatings>('/tickets/feedback/sections/', { params });
  return data;
}

