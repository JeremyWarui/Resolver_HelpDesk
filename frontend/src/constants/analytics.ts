// The reporting vocabulary: the windows a report is read over, and which files
// each role may download.

import type { Bucket, UserRole } from '@/types';

export type RangeKey = 'day' | 'week' | 'month' | 'quarter' | 'year';

/** The windows a report may be read over, and how finely each one is cut. */
export const RANGES: Record<RangeKey, { label: string; days: number; bucket: Bucket }> = {
  day: { label: 'Today', days: 1, bucket: 'day' },
  week: { label: 'This Week', days: 7, bucket: 'day' },
  month: { label: 'This Month', days: 30, bucket: 'day' },
  quarter: { label: 'This Quarter', days: 90, bucket: 'week' },
  year: { label: 'This Year', days: 365, bucket: 'month' },
};

export const RANGE_KEYS = Object.keys(RANGES) as RangeKey[];

/** The month Kenya's financial year starts in. Mirrors `FY_START_MONTH` in `analytics/metrics.py`. */
export const FY_START_MONTH = 7;

/** A report's period: a rolling window, or a financial year (named by the year it starts) or one of its quarters. */
export type ReportPeriod =
  | { kind: 'range'; key: RangeKey }
  | { kind: 'fiscal'; fy: number; quarter: number | null };

export const DEFAULT_PERIOD: ReportPeriod = { kind: 'range', key: 'month' };

/** The year and month it is in Nairobi, whatever the browser's own timezone. */
function nairobiMonth(now: Date): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', year: 'numeric', month: 'numeric' })
    .formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: part('year'), month: part('month') };
}

/** The financial year a moment falls in: 2026 for 2026/27. */
export function fyOf(now: Date = new Date()): number {
  const { year, month } = nairobiMonth(now);
  return month >= FY_START_MONTH ? year : year - 1;
}

/** Which quarter of its financial year a moment falls in, 1 to 4. */
export function quarterOf(now: Date = new Date()): number {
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

/**
 * The financial periods the picker offers: this year and its quarters so far,
 * then last year and its four. A quarter yet to start is never offered; the
 * server would refuse it.
 */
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

export function samePeriod(a: ReportPeriod, b: ReportPeriod): boolean {
  return periodLabel(a) === periodLabel(b);
}

/** The roles that download both report files. Mirrors `REPORT_ROLES` in `analytics/export.py`. */
export const REPORT_ROLES: UserRole[] = ['admin', 'manager', 'hod', 'hos', 'technician'];

/** What each role's Ratings page shows besides its figures and comments: a row per technician, and the jobs waiting for a rating. */
export const RATINGS_PAGE: Partial<Record<UserRole, { technicians: boolean; waiting: boolean }>> = {
  hos: { technicians: true, waiting: true },
  hod: { technicians: true, waiting: true },
  manager: { technicians: true, waiting: true },
  // Their own jobs only: the figures are about them, and the waiting list is not theirs to chase.
  technician: { technicians: false, waiting: false },
};
