import { StatCardRow, periodFigures } from '@/components/shared/data/StatCard';
import { Panel } from '@/components/shared/data/Panel';
import { DayBars } from '@/components/shared/data/DayBars';
import { FigureTable, OnTime, type FigureColumn } from '@/components/shared/data/FigureTable';
import RangeSelector from '@/components/shared/data/RangeSelector';
import ReportDownloads from '@/components/shared/data/ReportDownloads';
import { useAnalytics } from '@/hooks/useAnalytics';
import { useReportFilters } from '@/hooks/useReportFilters';
import { useTechnicianLine } from '@/hooks/useTechnicianLine';
import { periodBefore, periodParams } from '@/constants/analytics';
import { bucketLabel, duration } from '@/utils/date';
import { formatRating, roundPct } from '@/utils/format';
import type { BreakdownRow } from '@/types';

/** The by-issue table; an on-time share under `target` reads red, as on every report. */
const byIssueColumns = (target: number | undefined): FigureColumn<BreakdownRow>[] => [
  { header: 'Issue', track: 'minmax(0,1.5fr)', cell: (r) => <span className="font-medium">{r.label}</span> },
  { header: 'Resolved', track: '70px', right: true, cell: (r) => r.settled },
  {
    header: 'On time', track: '70px', right: true,
    cell: (r) => <OnTime row={r} target={target} format={roundPct} />,
  },
  { header: 'Time to resolve', track: '120px', right: true, desktopOnly: true, cell: (r) => duration(r.resolution_seconds_avg) },
  { header: 'Rating', track: '70px', right: true, desktopOnly: true, cell: (r) => formatRating(r.rating_avg, false) },
];

/** Points with work below which a trend says nothing: four days or weeks, or two months. */
const fewPoints = (bucket: string | undefined) => (bucket === 'month' ? 2 : 4);

/** A technician's report on their own work, against the period before. */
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
      {/* The page's header is hidden on a phone, and the dates with it. */}
      <p className="text-detail text-text-muted sm:hidden"><TechnicianReportsLine /></p>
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

/** My Reports' line under its title: "Plumbing · Nairobi · 1 to 30 November, against 1 to 31 October". */
export function TechnicianReportsLine() {
  const { period } = useReportFilters();
  const { data } = useAnalytics(periodParams(period));
  const line = useTechnicianLine(data && `${data.period_label}, against ${data.previous_label}`);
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
