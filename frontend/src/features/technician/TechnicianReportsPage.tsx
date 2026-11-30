import { Check, Clock, Star } from 'lucide-react';
import { StatCardRow, type StatCardProps } from '@/components/shared/data/StatCard';
import { Panel } from '@/components/shared/data/Panel';
import { DayBars } from '@/components/shared/data/DayBars';
import { FigureTable, type FigureColumn } from '@/components/shared/data/FigureTable';
import RangeSelector from '@/components/shared/data/RangeSelector';
import ReportDownloads from '@/components/shared/data/ReportDownloads';
import { useAnalytics } from '@/hooks/useAnalytics';
import { useTicketFilterOptions } from '@/hooks/tickets/useTickets';
import { useReportFilters } from '@/hooks/useReportFilters';
import { useAuthStore } from '@/stores/authStore';
import { periodBefore, periodLabel, periodParams } from '@/constants/analytics';
import { bucketLabel, formatSeconds } from '@/utils/date';
import { formatPct } from '@/utils/format';
import type { BreakdownRow, Totals } from '@/types';

/** Below this share on time an issue's figure reads red. */
const ON_TIME_FLOOR = 70;

const BY_ISSUE: FigureColumn<BreakdownRow>[] = [
  { header: 'Issue', track: 'minmax(0,1.5fr)', cell: (r) => <span className="font-medium">{r.label}</span> },
  { header: 'Resolved', track: '90px', right: true, cell: (r) => r.settled },
  {
    header: 'On time', track: '100px', right: true,
    cell: (r) => <span className={r.resolution_sla_pct != null && r.resolution_sla_pct < ON_TIME_FLOOR ? 'font-semibold text-tone-red' : 'font-semibold'}>{formatPct(r.resolution_sla_pct == null ? null : Math.round(r.resolution_sla_pct))}</span>,
  },
  { header: 'Time to resolve', track: '120px', right: true, cell: (r) => formatSeconds(r.resolution_seconds_avg) },
  { header: 'Rating', track: '90px', right: true, cell: (r) => (r.rating_avg == null ? '—' : r.rating_avg.toFixed(1)) },
];

/** Points with work below which a trend says nothing: four days or weeks, or two months. */
const fewPoints = (bucket: string | undefined) => (bucket === 'month' ? 2 : 4);

/** "31 the month before": a figure from the period before, in words. */
const before = (value: string | number | null | undefined, when: string) => (value == null || value === '—' ? `None ${when}` : `${value} ${when}`);

/**
 * A technician's report on their own work (N5): what they resolved, how much
 * on time, how fast and how they were rated, each against the period before;
 * assigned and resolved over the period, and the same figures by issue. The
 * downloads print the same figures (`analytics/export.py`). The period is the
 * header's, held in the address.
 */
export default function TechnicianReportsPage() {
  const { period } = useReportFilters();
  const params = periodParams(period);
  const { data, loading } = useAnalytics(params);
  const byIssue = useAnalytics({ ...params, group_by: 'service_item' });
  const t: Partial<Totals> = data?.totals ?? {};
  const p: Partial<Totals> = data?.previous ?? {};
  const when = periodBefore(period);
  const pct = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v)}%`);
  const thin = !!data && data.trend.filter((point) => point.total || point.settled).length < fewPoints(params.bucket);

  const stats: (StatCardProps & { id: string })[] = [
    { id: 'resolved', label: 'Resolved', value: t.settled ?? 0, detail: before(p.settled, when), icon: Check, tone: 'green' },
    { id: 'on-time', label: 'On time', value: pct(t.resolution_sla_pct), detail: before(pct(p.resolution_sla_pct), when), icon: Check, tone: 'green' },
    {
      id: 'time', label: 'Time to resolve', value: formatSeconds(t.resolution_seconds_avg ?? null), icon: Clock, tone: 'violet',
      detail: before(p.resolution_seconds_avg == null ? null : formatSeconds(p.resolution_seconds_avg), when),
    },
    {
      id: 'rating', label: 'Rating', value: t.rating_avg == null ? '—' : `${t.rating_avg.toFixed(1)} ★`, icon: Star, tone: 'gold',
      detail: `${t.rating_count ?? 0} rating${t.rating_count === 1 ? '' : 's'}`,
    },
  ];

  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <StatCardRow cards={stats} loading={loading} />
      <div data-testid="report-charts" className="grid items-start gap-3.5 lg:grid-cols-2">
        <Panel title={params.bucket === 'day' ? 'Assigned and resolved, day by day' : params.bucket === 'month' ? 'Assigned and resolved, month by month' : 'Assigned and resolved, week by week'}>
          {thin ? (
            <p className="px-4 py-10 text-center text-sm text-text-muted">Your figures fill in as you resolve jobs.</p>
          ) : (
            <DayBars size="short" raised="Assigned to you" loading={loading} bars={data?.trend.map((point, i) => ({
              label: bucketLabel(point.bucket, params.bucket, i),
              raised: point.total, resolved: point.settled,
            })) ?? null} />
          )}
        </Panel>
        <Panel title="By issue">
          <FigureTable label="By issue" columns={BY_ISSUE} rows={byIssue.data?.breakdown ?? null} rowKey={(r) => r.key}
            empty={{ title: 'No jobs this period', body: 'Jobs assigned to you show here by issue.' }} />
        </Panel>
      </div>
    </div>
  );
}

/** My Reports' line under its title: "Plumbing · Nairobi · This month, against the month before". */
export function TechnicianReportsLine() {
  const user = useAuthStore((s) => s.user);
  const { trades } = useTicketFilterOptions();
  const { period } = useReportFilters();
  return <>{[trades.map((t) => t.name).join(', '), user?.home_campus_name, `${periodLabel(period)}, against ${periodBefore(period)}`].filter(Boolean).join(' · ')}</>;
}

/** My Reports' header controls: the period and the two downloads. */
export function TechnicianReportsActions() {
  const { period, setPeriod } = useReportFilters();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <RangeSelector value={period} onChange={setPeriod} fiscal />
      <ReportDownloads role="technician" params={periodParams(period)} />
    </div>
  );
}
