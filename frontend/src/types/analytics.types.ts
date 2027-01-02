// What the `/analytics/` endpoints take and return.

/** A period: a rolling number of days, or a financial year by the year it starts and optionally one of its quarters (1 to 4), which wins over days. */
export interface PeriodParams {
  days?: number;
  fy?: number;
  quarter?: number;
}

/** A report's period, and the campus it is narrowed to. */
export interface ReportParams extends PeriodParams {
  campus?: number;
}

export type Bucket = 'day' | 'week' | 'month';

/** What was raised in a period (`total`), and what was resolved in it whenever it was raised (`settled`), with how that went. */
export interface Totals {
  total: number;
  settled: number;
  resolution_sla_pct: number | null;
  resolution_seconds_avg: number | null;
  rating_avg: number | null;
  rating_count: number;
}

/** How one campus, section, technician, building, issue or priority stands: its work open now, and its figures for the period. */
export interface StandingRow extends Totals {
  key: number;
  label: string;
  open_now: number;
  waiting: number;
  with_technician: number;
  on_hold: number;
  overdue: number;
  /** Of a building: what is reported there most, and when it last was. */
  top_issue?: { name: string; count: number } | null;
  last_raised_at?: string | null;
}

export type StandingBy = 'campus' | 'trade' | 'technician' | 'facility' | 'service_item' | 'priority';

/** Raised and resolved in one day, week or month. */
export interface TrendRow { start: string; raised: number; resolved: number }

/** `/analytics/overview/`: the Overview and Service quality tabs of Reports, and a technician's own report. */
export interface OverviewEnvelope {
  /** "July to September". */
  period_label: string;
  target_pct: number;
  /** `met` and `missed` are the resolved jobs that had a target; `overdue` and `on_hold` are right now. */
  totals: Totals & { met: number; measurable: number; missed: number; overdue: number; on_hold: number };
  trend: { bucket: Bucket; rows: TrendRow[] };
  tables: Partial<Record<StandingBy, StandingRow[]>>;
}

/** `/analytics/hotspots/`: the Buildings and repeats tab. A repeat is one section needed at one building three times or more in the period. */
export interface HotspotsEnvelope {
  period_label: string;
  with_repeats: number;
  with_tickets: number;
  busiest: { name: string; campus: string; count: number } | null;
  most_reported: { name: string; count: number } | null;
  buildings: { id: number; name: string; campus: string; tickets: number; top_issue: { name: string; count: number } | null }[];
  repeats: { facility: number; building: string; campus: string; trade_id: number; trade: string; count: number }[];
  /** Tickets by section and type of building. */
  grid: { types: string[]; rows: { trade: string; counts: number[] }[] };
}

/** One of the Things to Note, with the ids it is about. */
export interface DashboardNote {
  kind: 'unassigned' | 'overdue_campus' | 'overdue_trade' | 'late_campus' | 'gap' | 'behind' | 'repeat';
  title: string;
  line: string;
  campus?: number;
  trade?: number;
  facility?: number;
}

/** One thing that stops people or work, for the admin to put right. */
export type Fix = { title: string; line: string } & (
  | { kind: 'left_behind'; user: number; jobs: number }
  | { kind: 'account'; user: number }
  | { kind: 'gap'; campus: number; trade: number }
  | { kind: 'post'; campus: number; role: 'hos' | 'hod' }
);

/** `/analytics/dashboard/`. */
export interface DashboardEnvelope {
  /** Right now. */
  live: { waiting: number; overdue: number };
  this_week: Omit<Totals, 'resolution_seconds_avg'>;
  last_week: Pick<Totals, 'total' | 'settled' | 'resolution_sla_pct'>;
  /** The last 14 days, a row each. */
  trend: TrendRow[];
  target_pct: number;
  /** A row per campus for the admin and manager, per section for an HOS or HOD, over 30 days. */
  table: StandingRow[];
  notes: DashboardNote[];
  /** The admin's alone. */
  upkeep: {
    fixes: Fix[];
    escalation: { state: 'never' | 'stale' | 'failing' | 'running'; last_run_at: string | null; every_minutes: number };
    emails_on: boolean;
    issues: number;
  } | null;
}

/** `/analytics/gaps/`: a section nobody covers at a campus, and the work open there. */
export interface Gap { campus_id: number; campus: string; trade_id: number; trade: string; open: number }
