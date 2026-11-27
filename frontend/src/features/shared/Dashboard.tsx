import { useState } from 'react';
import { Check, Clock, Inbox, Star } from 'lucide-react';
import { StatCardRow, type StatCardProps } from '@/components/shared/data/StatCard';
import { Panel } from '@/components/shared/data/Panel';
import { DayBars } from '@/components/shared/data/DayBars';
import { OpenWorkBars } from '@/components/shared/data/OpenWorkBars';
import { FigureTable, type FigureColumn } from '@/components/shared/data/FigureTable';
import PeriodPicker from '@/components/shared/data/PeriodPicker';
import { EmptyState } from '@/components/shared/feedback/EmptyState';
import { useDashboard } from '@/hooks/useAnalytics';
import { cn } from '@/lib/utils';
import { formatSeconds } from '@/utils/date';
import { belowTarget, formatPct as pct } from '@/utils/format';
import type { DashboardEnvelope, DashboardPeriod, OverviewCampus } from '@/types';

const PERIODS = [7, 30, 90] as const;
const PERIOD_LABEL: Record<DashboardPeriod, string> = { 7: 'This week', 30: 'This month', 90: 'This quarter' };

/** "Nov 19", read in the viewer's own timezone. */
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/**
 * The dashboard of the manager, the HOD and the HOS (A1): the operation right
 * now and over the last seven days, against the seven before. The server
 * scopes it: every campus, cut by campus, for the manager; one campus, cut by
 * trade, for an HOS or HOD. Every figure comes from `/analytics/dashboard/`.
 */
export default function Dashboard() {
  const [trendDays, setTrendDays] = useState<DashboardPeriod>(7);
  const { data, loading, error } = useDashboard({ trend_days: trendDays });
  const byCampus = (data?.open_by ?? 'campus') === 'campus';
  const rows = data ? (byCampus ? data.campus_table : data.trade_table) ?? [] : null;
  const trend = data?.trend;

  if (error) {
    return <div className="px-5 py-4"><EmptyState kind="error" title="The dashboard could not be loaded" body="Try again in a moment." /></div>;
  }
  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <StatCardRow cards={cards(data)} loading={loading} />
      <div className="grid gap-3.5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel
          title={trend?.bucket === 'week' ? 'Raised and resolved, week by week' : 'Raised and resolved, day by day'}
          right={(
            <PeriodPicker label="Raised and resolved period" value={String(trendDays)}
              onChange={(v) => setTrendDays(Number(v) as DashboardPeriod)}
              options={PERIODS.map((d) => ({ value: String(d), label: PERIOD_LABEL[d] }))} />
          )}
        >
          <DayBars loading={loading}
            bars={trend?.rows.map((r, i) => ({ label: trend.bucket === 'week' ? `Week ${i + 1}` : day(r.start), raised: r.raised, resolved: r.resolved })) ?? null} />
        </Panel>
        <Panel title={`Open work by ${byCampus ? 'campus' : 'trade'}`}>
          <OpenWorkBars rows={data?.open_work ?? null} />
        </Panel>
      </div>
      <Panel title={byCampus ? 'Campuses' : 'Trades'}
        right={<span className="text-detail text-text-muted">Last seven days · open and overdue are right now</span>}>
        <FigureTable label={byCampus ? 'Campuses' : 'Trades'} columns={columns(byCampus ? 'Campus' : 'Trade', rows, data?.target_pct)}
          rows={rows} rowKey={(r) => r.key} empty={{ title: 'Nothing raised yet', body: 'Each row fills in as jobs are raised.' }} />
      </Panel>
    </div>
  );
}

/** The breakdown's columns. The row with most overdue, and an on-time share under target, read red. */
function columns(first: string, rows: OverviewCampus[] | null, target: number | undefined): FigureColumn<OverviewCampus>[] {
  const worst = Math.max(0, ...(rows ?? []).map((r) => r.overdue));
  return [
    { header: first, track: 'minmax(0,1.2fr)', cell: (r) => <b className="font-bold">{r.label}</b> },
    { header: 'Raised', track: 'minmax(0,1fr)', right: true, cell: (r) => r.total },
    { header: 'Open', track: 'minmax(0,1fr)', right: true, cell: (r) => r.open_now },
    { header: 'Overdue', track: 'minmax(0,1fr)', right: true, cell: (r) => <span className={cn(worst > 0 && r.overdue === worst && 'text-tone-red')}>{r.overdue}</span> },
    { header: 'On time', track: 'minmax(0,1fr)', right: true, cell: (r) => <span className={cn('font-semibold', belowTarget(r.resolution_sla_pct, target) && 'text-tone-red')}>{pct(r.resolution_sla_pct)}</span> },
    { header: 'Time to resolve', track: 'minmax(0,1fr)', right: true, cell: (r) => formatSeconds(r.resolution_seconds_avg) },
    { header: 'Rating', track: '90px', right: true, cell: (r) => (r.rating_avg == null ? '—' : r.rating_avg.toFixed(1)) },
  ];
}

function cards(data: DashboardEnvelope | null): (StatCardProps & { id: string })[] {
  const live = data?.live;
  const now = data?.this_week;
  const before = data?.last_week;
  return [
    { id: 'raised', label: 'Raised', value: now?.total ?? 0, detail: `${before?.total ?? 0} last week`, icon: Inbox, tone: 'blue' },
    { id: 'resolved', label: 'Resolved', value: now?.settled ?? 0, detail: `${before?.settled ?? 0} last week`, icon: Check, tone: 'green' },
    { id: 'overdue', label: 'Overdue now', value: live?.overdue ?? 0, detail: `${live?.at_hod ?? 0} with the HOD`, icon: Clock, tone: 'red', alert: !!live?.overdue },
    { id: 'on-time', label: 'On time', value: pct(now?.resolution_sla_pct), detail: `${pct(before?.resolution_sla_pct)} last week`, icon: Check, tone: 'green' },
    { id: 'fix', label: 'Time to resolve', value: formatSeconds(now?.resolution_seconds_avg ?? null), detail: `${formatSeconds(before?.resolution_seconds_avg ?? null)} last week`, icon: Clock, tone: 'violet' },
    { id: 'rating', label: 'Rating', value: now?.rating_avg == null ? '—' : `${now.rating_avg.toFixed(1)} ★`, detail: `${now?.rating_count ?? 0} ratings this week`, icon: Star, tone: 'gold' },
  ];
}
