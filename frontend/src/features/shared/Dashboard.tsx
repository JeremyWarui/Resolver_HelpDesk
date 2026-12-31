import { useState } from 'react';
import { Clock, UserPlus } from 'lucide-react';
import { StatCardRow, periodFigures, type StatCardItem } from '@/components/shared/data/StatCard';
import { Panel } from '@/components/shared/data/Panel';
import { DayBars } from '@/components/shared/data/DayBars';
import { OpenWorkBars } from '@/components/shared/data/OpenWorkBars';
import { FigureTable, OnTime, type FigureColumn } from '@/components/shared/data/FigureTable';
import HeaderSelect from '@/components/shared/data/HeaderSelect';
import { EmptyState } from '@/components/shared/feedback/EmptyState';
import { sectionHref } from '@/constants/roleNav';
import { EVERY_CAMPUS_ROLES } from '@/constants/roles';
import { useDashboard } from '@/hooks/useAnalytics';
import { useRole } from '@/lib/auth/permissions';
import { cn } from '@/lib/utils';
import { bucketLabel, duration } from '@/utils/date';
import { formatRating } from '@/utils/format';
import type { DashboardEnvelope, DashboardPeriod, FigureRow } from '@/types';

const PERIODS = [7, 30, 90] as const;
const PERIOD_LABEL: Record<DashboardPeriod, string> = { 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days' };

/**
 * The dashboard of the admin, manager, HOD and HOS: work right now, and the last seven days against the seven before.
 * The admin and manager see a row per campus; the HOD and HOS a row per section.
 */
export default function Dashboard() {
  const role = useRole() ?? 'hos';
  const [trendDays, setTrendDays] = useState<DashboardPeriod>(7);
  const { data, loading, error } = useDashboard({ trend_days: trendDays });
  const byCampus = EVERY_CAMPUS_ROLES.includes(role);
  const rows = data?.table ?? null;
  const trend = data?.trend;

  if (error) {
    return <div className="px-5 py-4"><EmptyState kind="error" title="The dashboard could not be loaded" body="Try again in a moment." /></div>;
  }
  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <StatCardRow cards={cards(data, sectionHref(role, 'tickets'))} loading={loading} />
      <div className="grid gap-3.5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel
          title={trend?.bucket === 'week' ? 'Raised and resolved, week by week' : 'Raised and resolved, day by day'}
          right={(
            <HeaderSelect label="Raised and resolved period" value={String(trendDays)}
              onChange={(v) => setTrendDays(Number(v) as DashboardPeriod)}
              options={PERIODS.map((d) => ({ value: String(d), label: PERIOD_LABEL[d] }))} />
          )}
        >
          <DayBars loading={loading}
            bars={trend?.rows.map((r, i) => ({ label: bucketLabel(r.start, trend.bucket, i), raised: r.raised, resolved: r.resolved })) ?? null} />
        </Panel>
        <Panel title={`Open work by ${byCampus ? 'campus' : 'section'}`}>
          <OpenWorkBars rows={data?.open_work ?? null} />
        </Panel>
      </div>
      <Panel title={byCampus ? 'Campuses' : 'Sections'}
        right={<span className="text-detail text-text-muted">Last seven days · open and overdue are right now</span>}>
        <FigureTable label={byCampus ? 'Campuses' : 'Sections'} columns={columns(byCampus ? 'Campus' : 'Section', rows, data?.target_pct)}
          rows={rows} rowKey={(r) => r.key} empty={{ title: 'Nothing raised yet', body: 'Each row fills in as jobs are raised.' }} />
      </Panel>
    </div>
  );
}

/** The breakdown's columns. The row with most overdue, and an on-time share under target, read red. */
function columns(first: string, rows: FigureRow[] | null, target: number | undefined): FigureColumn<FigureRow>[] {
  const worst = Math.max(0, ...(rows ?? []).map((r) => r.overdue));
  return [
    { header: first, track: 'minmax(0,1.2fr)', cell: (r) => <b className="font-bold">{r.label}</b> },
    { header: 'Raised', track: 'minmax(0,1fr)', right: true, cell: (r) => r.total },
    { header: 'Open', track: 'minmax(0,1fr)', right: true, cell: (r) => r.open_now },
    { header: 'Overdue', track: 'minmax(0,1fr)', right: true, cell: (r) => <span className={cn(worst > 0 && r.overdue === worst && 'text-tone-red')}>{r.overdue}</span> },
    { header: 'On time', track: 'minmax(0,1fr)', right: true, cell: (r) => <OnTime row={r} target={target} /> },
    { header: 'Time to resolve', track: 'minmax(0,1fr)', right: true, cell: (r) => duration(r.resolution_seconds_avg) },
    { header: 'Rating', track: '90px', right: true, cell: (r) => formatRating(r.rating_avg, false) },
  ];
}

/** What to act on now, each opening its jobs in the ticket table at `tickets`; then how the week went. */
function cards(data: DashboardEnvelope | null, tickets: string): StatCardItem[] {
  const live = data?.live;
  const f = periodFigures(data?.this_week, data?.last_week, 'the week before');
  const unassigned = (data?.open_work ?? []).reduce((sum, row) => sum + row.waiting, 0);
  return [
    { id: 'unassigned', label: 'Unassigned', value: unassigned, detail: unassigned ? 'waiting right now' : 'none right now', icon: UserPlus, tone: 'blue', to: `${tickets}?show=open` },
    { id: 'overdue', label: 'Overdue now', value: live?.overdue ?? 0, detail: `${live?.at_hod ?? 0} with the HOD`, icon: Clock, tone: 'red', alert: !!live?.overdue, to: `${tickets}?show=overdue` },
    f.raised,
    f.resolved,
    f.onTime,
    f.rating,
  ];
}
