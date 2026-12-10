import { StatCardRow, periodFigures } from '@/components/shared/data/StatCard';
import { Panel } from '@/components/shared/data/Panel';
import { DayBars } from '@/components/shared/data/DayBars';
import { FigureTable, type FigureColumn } from '@/components/shared/data/FigureTable';
import RangeSelector from '@/components/shared/data/RangeSelector';
import ReportDownloads from '@/components/shared/data/ReportDownloads';
import { useAnalytics } from '@/hooks/useAnalytics';
import { useReportFilters } from '@/hooks/useReportFilters';
import { useTechnicianLine } from '@/hooks/useTechnicianLine';
import { periodBefore, periodLabel, periodParams } from '@/constants/analytics';
import { bucketLabel, duration } from '@/utils/date';
import { belowTarget, formatRating, roundPct as pct } from '@/utils/format';
import { cn } from '@/lib/utils';
import type { BreakdownRow } from '@/types';

/** The by-issue table; an on-time share under `target` reads red, as on every report. */
const byIssueColumns = (target: number | undefined): FigureColumn<BreakdownRow>[] => [
  { header: 'Issue', track: 'minmax(0,1.5fr)', cell: (r) => <span className="font-medium">{r.label}</span> },
  { header: 'Resolved', track: '90px', right: true, cell: (r) => r.settled },
  {
    header: 'On time', track: '100px', right: true,
    cell: (r) => <span className={cn('font-semibold', belowTarget(r.resolution_sla_pct, target) && 'text-tone-red')}>{pct(r.resolution_sla_pct)}</span>,
  },
  { header: 'Time to resolve', track: '120px', right: true, cell: (r) => duration(r.resolution_seconds_avg) },
  { header: 'Rating', track: '90px', right: true, cell: (r) => formatRating(r.rating_avg, false) },
];

/** Points with work below which a trend says nothing: four days or weeks, or two months. */
const fewPoints = (bucket: string | undefined) => (bucket === 'month' ? 2 : 4);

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
  const thin = !!data && data.trend.filter((point) => point.total || point.settled).length < fewPoints(params.bucket);

  const f = periodFigures(data?.totals, data?.previous, periodBefore(period));
  const stats = [f.resolved, f.onTime, f.time, f.rating];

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
          <FigureTable label="By issue" columns={byIssueColumns(byIssue.data?.target_pct)} rows={byIssue.data?.breakdown ?? null} rowKey={(r) => r.key}
            empty={{ title: 'No jobs this period', body: 'Jobs assigned to you show here by issue.' }} />
        </Panel>
      </div>
    </div>
  );
}

/** My Reports' line under its title: "Plumbing · Nairobi · This month, against the month before". */
export function TechnicianReportsLine() {
  const { period } = useReportFilters();
  const line = useTechnicianLine(`${periodLabel(period)}, against ${periodBefore(period)}`);
  return <>{line}</>;
}

/** My Reports' header controls: the period and the two downloads. */
export function TechnicianReportsActions() {
  const { period, setPeriod } = useReportFilters();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <RangeSelector value={period} onChange={setPeriod} />
      <ReportDownloads role="technician" params={periodParams(period)} />
    </div>
  );
}
