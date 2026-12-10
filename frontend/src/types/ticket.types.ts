/** A priority level with its two SLA targets and its two escalation thresholds. */
export interface Priority {
  id: number;
  name: string;
  /** 1 is lowest, and what a job opens at when its issue sets no default. */
  rank: number;
  response_minutes: number;
  resolution_minutes: number;
  escalate_to_hos_minutes: number;
  escalate_to_hod_minutes: number;
}

/** A campus, a trade or a facility type, as another record refers to it. */
export interface CodeRef {
  id: number;
  name: string;
  code: string;
}

/** How a person appears inside a ticket payload. `full_name` is never blank. */
export interface AssignedUser {
  id: number;
  full_name: string;
}

export interface Ticket {
  id: number;
  ticket_no: string;
  /** The job card it was raised on; null only on a `TKT-` ticket raised alone. */
  job_card_no?: string | null;
  description: string;
  /** `cancelled`: withdrawn by its requester before anyone had it. Final. */
  status: 'open' | 'assigned' | 'in_progress' | 'pending' | 'resolved' | 'closed' | 'cancelled';
  /** The level; the detail adds the resolution target it is measured against. */
  priority?: { name: string; resolution_minutes?: number };
  current_level?: 'technician' | 'hos' | 'hod';


  // Read-only nested objects
  /** The requester's campus. Derived server-side, never chosen. */
  requester_campus: { id: number; name: string };
  /** The trade that owns the work — Plumbing, Electrical, and so on. Derived
   *  server-side from the chosen service item; together with `requester_campus`
   *  it is the pair a technician is scoped to. */
  trade: CodeRef;
  raised_by: AssignedUser;
  assigned_to: AssignedUser | null;

  // SLA timestamps (server-owned; paused_at non-null means SLA frozen, and is
  // on list rows too, so a held list can say how long)
  /** When the SLA clock last started: when the ticket was raised, or reopened. */
  clock_started_at: string;
  resolution_due_at?: string | null;
  paused_at?: string | null;

  /** Detail shape only: the caller sees this ticket only as its requester,
   *  not as staff who also raised it. */
  viewer_is_requester?: boolean;
  /** The facility's name, on a list row. */
  facility?: string;
  /** Where in the facility, in the requester's words. */
  location_detail: string;
  /** What the HOS wrote when they last assigned it; empty to its requester. */
  handover_note: string;

  // Timestamps
  created_at: string;
  /** When work finished. Settled SLA outcomes are judged against this, not the clock. */
  resolved_at?: string | null;

  // Why the ticket is on hold. Set on the way into 'pending', cleared on the
  // way out, so a non-empty `pending_reason` and a running status cannot
  // disagree. `pending_reason_display` is the label, resolved server-side.
  pending_reason?: string | null;
  pending_reason_display?: string | null;

  /** The stars it was given; null until the requester rates it. */
  rating: number | null;

  /** Past its resolution deadline right now, decided server-side. A paused
   *  ticket is never breaching. Read this, never `resolution_due_at` against
   *  the clock, so a row's colour agrees with the badge on the ticket and the
   *  count on the dashboard. */
  is_breaching?: boolean;

  /** Detail only: the server's verdict on the resolution target, from
   *  `tickets/sla.py`. Null while live and on time, or with no target. */
  sla_outcome?: 'met' | 'missed' | 'overdue' | null;

  /** Detail only: a phone number is for whoever opens the ticket, not for a
   *  table. Stored E.164, rendered locally. */
  contact_phone?: string;
  /** The issue as a reader names it: "Loose · Door handle". */
  service_item: string;
}

/** One line of a job card. The server derives the trade, the campus and the priority. */
export interface JobCardJobPayload {
  service_item: number;
  description: string;
  /** The facility names its own type, so only its id is sent. */
  location: {
    facility: number;
    detail: string;
  };
}

export interface CreateJobCardPayload {
  jobs: JobCardJobPayload[];
  /** Asked once, and carried by every job on the card. */
  contact_phone?: string;
}

/** POST /job-cards/ answers with the card's number and each job's, in order. */
export interface CreatedJobCard {
  card_no: string;
  jobs: { id: number; ticket_no: string }[];
}

// Params for GET /tickets/ — role scoping enforced server-side from JWT.
export interface TicketsParams {
  status?: string;
  search?: string;
  page?: number;
  page_size?: number;
  mine?: 1;          // My Requests context: only tickets raised_by == self
  ordering?: string;
  // Server-side filters (narrow the role-scoped queryset; never widen scope)
  trade?: number;   // trade — Plumbing, Electrical, …
  /** The requester's campus, for a role that reads every campus. */
  campus?: number;
  /** '1' returns everything above the technician, in one request. */
  escalated?: '1';
  /** '1' returns live work past its resolution target (tickets/sla.py); paused and settled tickets are never overdue. */
  overdue?: '1';
  assigned_to?: number;  // technician (assignee) user id
  /** One facility's jobs: its history, beside the facility register. */
  facility?: number;
}

/** A `TicketLog.event_type`. */
type TicketEventType =
  | 'created' | 'assigned' | 'reassigned' | 'status_changed'
  | 'comment_added' | 'resolved' | 'closed'
  | 'reopened' | 'rated' | 'escalated' | 'priority_changed'
  | 'cancelled' | 'unassigned';

/** One row of the trail. A system action has no actor. */
export interface TicketTimelineEvent {
  id: number | string;
  event_type: TicketEventType;
  actor?: AssignedUser;
  note?: string;
  data?: Record<string, unknown>;
  created_at: string;
}

// ─── The escalation check (GET /escalations/, admin only) ───────────────────

/** One pass of the escalation check: the server's task (`scheduled`), an admin's
 *  Run now (`started_by`), or neither, a run typed at the command line. */
export interface EscalationRun {
  id: number;
  scheduled: boolean;
  /** `did_not_finish`: stopped with no error, as a task killed at its time limit does. */
  outcome: 'finished' | 'failed' | 'running' | 'did_not_finish';
  started_at: string;
  finished_at: string | null;
  started_by: string | null;
  to_hos: number;
  to_hod: number;
  seconds: number | null;
  error: string;
}

export interface EscalationStatus {
  /** Scheduled runs only. `never`: none has run. `stale`: none has started within
   *  `stale_after_minutes`. `failing`: runs start but error or do not finish. */
  state: 'never' | 'failing' | 'stale' | 'running';
  interval_minutes: number;
  stale_after_minutes: number;
  last_run: EscalationRun | null;
  /** What a run now would move. */
  due: { hos: number; hod: number };
  runs: EscalationRun[];
}

/** A ticket the check would move, as the preview names it. */
export interface EscalationMove {
  id: number;
  ticket_no: string;
  campus: string;
  from_level: 'technician' | 'hos';
  to_level: 'hos' | 'hod';
}

/** One job's outcome in a bulk action. `reason` says why a job was left as it was. */
interface BulkJobResult {
  id: number;
  /** Null when the job could not be reached at all. */
  ticket_no: string | null;
  ok: boolean;
  reason?: string;
  /** Who holds the job now, when someone else took it first. */
  holder?: { id: number; full_name: string } | null;
}

/**
 * What a bulk assign answers: a result per job, in the order asked. With any
 * job changed, the token that undoes it all and for how many seconds.
 */
export interface BulkResult {
  assignee: { id: number; full_name: string };
  jobs: BulkJobResult[];
  undo_token?: string;
  undo_seconds?: number;
}

/** A whole job card as the table's group header counts it, across every trade on it. */
export interface CardTotals {
  card_no: string;
  requester: string;
  /** Every job on the card, cancelled ones included. */
  jobs: number;
  /** The jobs not cancelled, which `done` and `rated` count against. */
  kept: number;
  facilities: number;
  done: number;
  /** How many carry the requester's stars. */
  rated: number;
  /** When its first job was raised. */
  raised: string;
  /** The trades on the card, by name. */
  trades: string[];
}
