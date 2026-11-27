import { CheckCircle2, ClipboardList, Hourglass, ShieldCheck, Star, Wrench } from 'lucide-react';
import { StatCardRow, type StatCardProps } from '@/components/shared/data/StatCard';
import { Panel } from '@/components/shared/data/Panel';
import { DayBars } from '@/components/shared/data/DayBars';
import { FigureTable, type FigureColumn } from '@/components/shared/data/FigureTable';
import RangeSelector from '@/components/shared/data/RangeSelector';
import ReportDownloads from '@/components/shared/data/ReportDownloads';
import { useAnalytics } from '@/hooks/useAnalytics';
import { useReportFilters } from '@/hooks/useReportFilters';
import { periodParams } from '@/constants/analytics';
import { formatSeconds } from '@/utils/date';
import type { BreakdownRow } from '@/types';

const COUNT: FigureColumn<BreakdownRow>[] = [
  { header: 'Status', track: 'minmax(0,1fr)', cell: (r) => r.label },
  { header: 'Jobs', track: '80px', right: true, cell: (r) => r.total },
];

/**
 * A technician's report on their own work: how many jobs, how fast, how many
 * on time, and how they were rated. The figures are the same `/analytics/`
 * ones every role reads, over the jobs assigned to them; the downloads print
 * the same headline (`summary_rows` in `analytics/export.py`). The period is
 * the header's (`TechnicianReportsActions`), held in the address.
 */
export default function TechnicianReportsPage() {
  const { period } = useReportFilters();
  const params = periodParams(period);
  const { data, loading } = useAnalytics(params);
  const byStatus = useAnalytics({ ...params, group_by: 'status' });
  const byTrade = useAnalytics({ ...params, group_by: 'trade' });
  // A breakdown by one trade says nothing; it shows once the period's jobs span two or more.
  const severalTrades = (byTrade.data?.breakdown.length ?? 0) > 1;
  const t = data?.totals;

  const stats: (StatCardProps & { id: string })[] = [
    { id: 'assigned', label: 'Jobs assigned', value: t?.total ?? 0, detail: 'Raised this period, and yours', icon: ClipboardList, tone: 'blue' },
    {
      id: 'active', label: 'Active now', value: t?.open_backlog ?? 0, alert: Boolean(t?.overdue), icon: Wrench, tone: 'amber',
      detail: t?.overdue ? `Live jobs on your bench · ${t.overdue} late` : 'Live jobs on your bench',
    },
    { id: 'finished', label: 'Jobs finished', value: t?.settled ?? 0, detail: 'Resolved or closed', icon: CheckCircle2, tone: 'green' },
    { id: 'time', label: 'Time to resolve', value: formatSeconds(t?.resolution_seconds_avg ?? null), detail: 'Holds left out', icon: Hourglass, tone: 'violet' },
    {
      id: 'on-time', label: 'Resolved on time', value: t?.resolution_sla_pct == null ? '—' : `${t.resolution_sla_pct}%`, icon: ShieldCheck, tone: 'green',
      detail: t ? `${t.missed} missed a deadline` : 'Finished by the deadline',
    },
    {
      id: 'rating', label: 'My rating', value: t?.rating_avg == null ? '—' : `${t.rating_avg.toFixed(1)} ★`, icon: Star, tone: 'gold',
      detail: `${t?.rating_count ?? 0} rating${t?.rating_count === 1 ? '' : 's'}`,
    },
  ];

  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <StatCardRow cards={stats} loading={loading} />
      <div data-testid="report-charts" className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Jobs raised and finished">
          <DayBars loading={loading} bars={data?.trend.map((p, i) => ({
            label: params.bucket === 'week' ? `Week ${i + 1}` : new Date(p.bucket).toLocaleDateString('en-US', params.bucket === 'month' ? { month: 'short' } : { month: 'short', day: 'numeric' }),
            raised: p.total, resolved: p.settled,
          })) ?? null} />
        </Panel>
        <div className="flex flex-col gap-3.5">
          <Panel title="Where my jobs stand">
            <FigureTable label="Where my jobs stand" columns={COUNT} rows={byStatus.data?.breakdown ?? null} rowKey={(r) => r.key}
              empty={{ title: 'No jobs this period', body: 'Jobs assigned to you show here by status.' }} />
          </Panel>
          {severalTrades && (
            <Panel title="By trade">
              <FigureTable label="By trade" columns={[{ ...COUNT[0], header: 'Trade' }, COUNT[1]]} rows={byTrade.data?.breakdown ?? null} rowKey={(r) => r.key}
                empty={{ title: 'No jobs this period', body: 'Jobs assigned to you show here by trade.' }} />
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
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
