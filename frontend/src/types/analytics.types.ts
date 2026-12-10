// The shape of GET /api/v1/analytics/ — the one reporting endpoint.

/** A period: a rolling number of days, or a financial year by the year it starts and optionally one of its quarters (1 to 4), which wins over days. */
interface PeriodParams {
  days?: number;
  fy?: number;
  quarter?: number;
}

export interface AnalyticsParams extends PeriodParams {
  /** One or two of the role's dimensions (`role_config.py`); none, and no breakdown is drawn. */
  group_by?: string;
  bucket?: Bucket;
}

export type Bucket = 'day' | 'week' | 'month';

/** The figures for the whole scope, and for every breakdown row. */
export interface Totals {
  total: number;
  open: number;
  settled: number;
  resolution_seconds_avg: number | null;
  resolution_sla_pct: number | null;
  rating_avg: number | null;
  rating_count: number;
}

/** One breakdown bucket. `label_2` is present when two dimensions were asked for. */
export interface BreakdownRow extends Totals {
  key: number | string;
  label: string;
  label_2?: string;
}

interface TrendPoint {
  bucket: string;
  total: number;
  settled: number;
}

/** The figures a report sets beside the period before. */
export type PeriodBefore = Pick<Totals, 'total' | 'settled' | 'resolution_sla_pct' | 'resolution_seconds_avg'>;

export interface AnalyticsEnvelope {
  totals: Totals;
  /** The same figures over the period before, as long and ending where this one starts. */
  previous: PeriodBefore;
  breakdown: BreakdownRow[];
  trend: TrendPoint[];
  /** The on-time share every report reads red below. */
  target_pct: number;
}

// The shape of GET /api/v1/analytics/overview/ — the HOD's and HOS's Reports page.

/** Service quality's filters: the period, and a campus or trade to narrow to. */
export interface QualityParams extends PeriodParams {
  campus?: number;
  trade?: number;
}

/** A download's period, and for a report over every campus, one campus (and for Service quality, one trade) to narrow it to. */
export interface ReportParams extends QualityParams {
  bucket?: Bucket;
}

export interface OverviewParams extends PeriodParams {
  bucket?: Bucket;
  /** A campus id: every section narrows to it. */
  campus?: number;
}

/** A trade or campus on Service quality: its requests and how they went, and what is open late now. */
export interface QualityRow {
  key: number;
  label: string;
  requests: number;
  resolved: number;
  /** Of the resolved with a target, the share on time; null with none. */
  within_pct: number | null;
  /** Live and past target now, not windowed. */
  open_late: number;
  rating_avg: number | null;
  rating_count: number;
}

/** One sentence for management, written by the server from the figures. */
export interface QualityFinding {
  kind: 'improving' | 'slipping' | 'steady' | 'unsettled' | 'below_target' | 'on_target' | 'satisfaction' | 'unrated' | 'too_few';
  text: string;
}

/** `/analytics/quality/`: the Service quality tab of the admin's and manager's Reports (M1).
 *  Served as shown: every percentage whole, every rating to one place. */
export interface QualityEnvelope {
  /** "July to September", and the period before's. */
  period_label: string;
  previous_label: string;
  /** The share within target a section is held to, as a whole percentage. */
  target_pct: number;
  cards: {
    requests: number;
    resolved: number;
    open: number;
    met: number;
    measurable: number;
    within_pct: number | null;
    within_pct_before: number | null;
    late: number;
    late_median_seconds: number | null;
    overdue: number;
    overdue_oldest_seconds: number | null;
    rating_avg: number | null;
    rating_count: number;
    /** Of the period's jobs that are resolved, the share rated: the same jobs as `resolved`. */
    rated_pct: number | null;
  };
  /** A row per Kenyan month of the period, empty ones too; `missed` finished past target. `label` is its
   *  name, or its dates when the period covers only part of it. */
  months: { label: string; total: number; met: number; missed: number; resolution_sla_pct: number | null }[];
  sections: QualityRow[];
  campuses: QualityRow[];
  findings: QualityFinding[];
  trade: { id: number; name: string } | null;
}

/** `/analytics/hotspots/`: the Facilities and recurring issues tab of the admin's and manager's Reports (M2).
 *  A repeat is a job at the same facility, place and issue as one within 90 days before it. */
export interface HotspotsEnvelope {
  /** "July to September". */
  period_label: string;
  cards: {
    facilities_with_repeats: number;
    facilities_with_jobs: number;
    /** Repeat jobs as a whole percentage of the period's jobs; null with none. */
    repeat_pct: number | null;
    busiest: { name: string; campus: string; jobs: number } | null;
    issue: { name: string; jobs: number; facilities: number } | null;
  };
  /** The busiest facilities, most jobs first. `trend` is jobs a month over the last four, oldest first. */
  facilities: { id: number; name: string; type: string; campus: string; jobs: number; issue: { name: string; count: number } | null; repeats: number; trend: number[] }[];
  /** The months `trend` counts, oldest first: "August". */
  trend_months: string[];
  /** Each issue back three or more times at one place within 90 days, with what is suggested; the first six.
   *  `location` is empty when no place was given. `span` says how often: "5 times in 74 days". */
  cases: { facility: string; campus: string; location: string; issue: string; count: number; span: string; note: string }[];
  /** How many cases there are in all. */
  case_count: number;
  /** Jobs by trade and facility type; a type with none at a trade is absent from its `jobs`. */
  grid: { types: string[]; rows: { trade: string; jobs: Record<string, number> }[] };
}

export interface OverviewInsight {
  kind: 'campus' | 'trade' | 'technician' | 'staffing' | 'facility' | 'escalated';
  text: string;
}

export interface OverviewFacility {
  key: number;
  label: string;
  campus: string;
  type: string;
  total: number;
  trades: { label: string; code: string | null; total: number }[];
  /** Each fault that came back at one place REPEAT_AT times or more within 90 days, and over how long. */
  repeats: { label: string; total: number; span: string }[];
  open_now: number;
  resolution_seconds_avg: number | null;
  /** `act`: a repeated fault; `watch`: many faults or slow to fix. */
  flag: 'act' | 'watch';
  suggestion: string;
}

export interface OverviewCampus {
  key: number;
  label: string;
  total: number;
  open_now: number;
  overdue: number;
  at_hod: number;
  resolution_sla_pct: number | null;
  resolution_seconds_avg: number | null;
  rating_avg: number | null;
  technicians: number;
}

/** A technician's jobs raised in the period and assigned to them, and what they hold now. */
export interface TechnicianRow {
  key: number;
  label: string;
  total: number;
  open_now: number;
  overdue: number;
  resolution_sla_pct: number | null;
  resolution_seconds_avg: number | null;
  rating_avg: number | null;
}

export interface OverviewEnvelope {
  range: { from: string; to: string };
  campus: { id: number; name: string } | null;
  target_pct: number;
  current: Totals;
  previous: PeriodBefore;
  insights: OverviewInsight[];
  facilities: OverviewFacility[];
  trades: { key: number; label: string; total: number; settled: number; resolution_sla_pct: number | null; rating_avg: number | null }[];
  /** The manager's: every campus. */
  campuses?: OverviewCampus[];
  trade_by_campus?: {
    trades: string[];
    rows: { campus: string; counts: Record<string, number>; total: number }[];
    totals: Record<string, number>;
    total: number;
  };
  /** An HOS's or HOD's: everyone working their campus. */
  technicians?: TechnicianRow[];
  trend: TrendPoint[];
  /** What is on hold right now, a row per reason. */
  bottlenecks: { total: number }[];
}

// The shape of GET /api/v1/analytics/dashboard/ — the admin's, manager's, HOD's and HOS's dashboard.

export interface DashboardEnvelope {
  /** Live work right now. */
  live: { overdue: number; at_hod: number };
  this_week: Pick<Totals, 'total' | 'settled' | 'resolution_sla_pct' | 'resolution_seconds_avg' | 'rating_avg' | 'rating_count'>;
  last_week: PeriodBefore;
  /** Raised and resolved over the chart's period: a row per day, or per seven days from the first. */
  trend: { bucket: Bucket; rows: { start: string; raised: number; resolved: number }[] };
  target_pct: number;
  /** What open work and the table are cut by: every campus for the admin and manager, every active trade for an HOS or HOD. */
  open_by: 'campus' | 'trade';
  /** Live work by stage, a row for each, calm ones included. */
  open_work: { key: number; label: string; open_now: number; waiting: number; with_technician: number; on_hold: number }[];
  /** The week's figures per campus or per trade, as `open_by` cuts them, in the Reports page's Campuses shape. */
  table: OverviewCampus[];
}

/** The periods the dashboard's chart offers, in days. */
export type DashboardPeriod = 7 | 30 | 90;

export interface DashboardParams {
  trend_days: DashboardPeriod;
}

// The shape of GET /api/v1/analytics/cover/ — technicians per (campus, trade).

export interface CoverEnvelope {
  /** The campuses the caller reads. */
  campuses: { id: number; name: string }[];
  /** Every active trade. */
  trades: { id: number; name: string; code: string }[];
  /** One per campus and trade: the technicians whose pair matches, and the live work there. */
  cells: { campus: number; trade: number; technicians: number; open: number }[];
}

