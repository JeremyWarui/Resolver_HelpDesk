// The reporting vocabulary: the windows a report is read over, and which files
// each role may download.

import type { Bucket, UserRole } from '@/types';

type RangeKey = 'day' | 'week' | 'month' | 'quarter' | 'year';

/** The windows a report may be read over, and how finely each one is cut. */
const RANGES: Record<RangeKey, { label: string; days: number; bucket: Bucket }> = {
  day: { label: 'Today', days: 1, bucket: 'day' },
  week: { label: 'Last 7 days', days: 7, bucket: 'day' },
  month: { label: 'Last 30 days', days: 30, bucket: 'week' },
  quarter: { label: 'Last 90 days', days: 90, bucket: 'week' },
  year: { label: 'Last 365 days', days: 365, bucket: 'month' },
};

export const RANGE_KEYS = Object.keys(RANGES) as RangeKey[];

/** The month Kenya's financial year starts in. Mirrors `FY_START_MONTH` in `analytics/metrics.py`. */
const FY_START_MONTH = 7;

/** A report's period: the last so many days, today included, or a financial year (named by the year it starts) or one of its quarters. */
export type ReportPeriod =
  | { kind: 'range'; key: RangeKey }
  | { kind: 'fiscal'; fy: number; quarter: number | null };

const DEFAULT_PERIOD: ReportPeriod = { kind: 'range', key: 'quarter' };

/** The year and month it is in Nairobi, whatever the browser's own timezone. */
function nairobiMonth(now: Date): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', year: 'numeric', month: 'numeric' })
    .formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: part('year'), month: part('month') };
}

/** The financial year a moment falls in: 2026 for 2026/27. */
function fyOf(now: Date = new Date()): number {
  const { year, month } = nairobiMonth(now);
  return month >= FY_START_MONTH ? year : year - 1;
}

/** Which quarter of its financial year a moment falls in, 1 to 4. */
function quarterOf(now: Date = new Date()): number {
  const { month } = nairobiMonth(now);
  return Math.floor(((month - FY_START_MONTH + 12) % 12) / 3) + 1;
}

/** 2026/27. */
export function fyName(fy: number): string {
  return `${fy}/${String((fy + 1) % 100).padStart(2, '0')}`;
}

/** What the period picker says for a period. */
export function periodLabel(period: ReportPeriod): string {
  if (period.kind === 'range') return RANGES[period.key].label;
  return period.quarter ? `FY ${fyName(period.fy)} Q${period.quarter}` : `FY ${fyName(period.fy)}`;
}

/** The period inside a sentence: "in the last 90 days", "in FY 2026/27 Q1". */
export function periodPhrase(period: ReportPeriod): string {
  if (period.kind === 'fiscal') return `in ${periodLabel(period)}`;
  return period.key === 'day' ? 'today' : `in the ${periodLabel(period).toLowerCase()}`;
}

/** The financial periods the picker offers: this year and its quarters so far, then last year and its four. */
export function fiscalPeriods(now: Date = new Date()): ReportPeriod[][] {
  const fy = fyOf(now);
  const current = quarterOf(now);
  const year = (y: number, quarters: number) => [
    { kind: 'fiscal' as const, fy: y, quarter: null },
    ...Array.from({ length: quarters }, (_, i) => ({ kind: 'fiscal' as const, fy: y, quarter: quarters - i })),
  ];
  return [year(fy, current), year(fy - 1, 4)];
}

/** The query params a period sends, with the trend's bucket. */
export function periodParams(period: ReportPeriod): { days?: number; fy?: number; quarter?: number; bucket: Bucket } {
  if (period.kind === 'range') {
    const { days, bucket } = RANGES[period.key];
    return { days, bucket };
  }
  return {
    fy: period.fy,
    ...(period.quarter ? { quarter: period.quarter } : {}),
    bucket: period.quarter ? 'week' : 'month',
  };
}

/** What a figure is set against: "the period before", "the quarter before". */
export function periodBefore(period: ReportPeriod): string {
  if (period.kind === 'fiscal') return period.quarter ? 'the quarter before' : 'the year before';
  return 'the period before';
}

/** A period as the address holds it: "month", "fy2026", "fy2026q1". */
export function periodKey(period: ReportPeriod): string {
  return period.kind === 'range' ? period.key : `fy${period.fy}${period.quarter ? `q${period.quarter}` : ''}`;
}

/** The period an address names, or the default when it names none it knows. */
export function periodFromKey(key: string | null): ReportPeriod {
  if (key && key in RANGES) return { kind: 'range', key: key as RangeKey };
  const fiscal = key?.match(/^fy(\d{4})(?:q([1-4]))?$/);
  return fiscal ? { kind: 'fiscal', fy: Number(fiscal[1]), quarter: fiscal[2] ? Number(fiscal[2]) : null } : DEFAULT_PERIOD;
}

export function samePeriod(a: ReportPeriod, b: ReportPeriod): boolean {
  return periodLabel(a) === periodLabel(b);
}

/** The roles that download both report files. Mirrors `REPORT_ROLES` in `analytics/report_data.py`. */
export const REPORT_ROLES: UserRole[] = ['admin', 'manager', 'hod', 'hos', 'technician'];

export type ReportTab = 'quality' | 'hotspots' | 'overview';

/** The Reports tabs of the admin and the manager. Every other role reads the overview, with no tabs. */
export const MANAGEMENT_TABS: { key: ReportTab; label: string }[] = [
  { key: 'quality', label: 'Service quality' },
  { key: 'hotspots', label: 'Facilities and recurring issues' },
  { key: 'overview', label: 'Overview' },
];
export const REPORT_TABS: Partial<Record<UserRole, typeof MANAGEMENT_TABS>> = { admin: MANAGEMENT_TABS, manager: MANAGEMENT_TABS };

/** Which Ratings page a role reads: `team`, a row per technician; or `own`, a technician's own ratings. */
export const RATINGS_PAGE: Partial<Record<UserRole, 'team' | 'own'>> = {
  hos: 'team',
  hod: 'team',
  technician: 'own',
};
