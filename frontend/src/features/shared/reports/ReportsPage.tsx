import { Link } from 'react-router-dom';
import { useState } from 'react';
import { Columns } from '@/components/layout/Columns';
import { PageBody, PageTabs } from '@/components/layout/PageHeader';
import { Figures } from '@/components/shared/data/Figures';
import { FigureTable } from '@/components/shared/data/FigureTable';
import { HeatGrid } from '@/components/shared/data/HeatGrid';
import { Panel, PanelEmpty, PanelRow } from '@/components/shared/data/Panel';
import { StandingTable } from '@/components/shared/data/StandingTable';
import { TabBar } from '@/components/shared/data/TabBar';
import { ThingsToNote } from '@/components/shared/data/ThingsToNote';
import { TrendChart } from '@/components/shared/data/TrendChart';
import { LoadFailed, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { Segmented } from '@/components/shared/forms/Segmented';
import { REPORT_TABS, TREND_TITLE } from '@/constants/analytics';
import { sectionHref } from '@/constants/roleNav';
import { EVERY_CAMPUS_ROLES } from '@/constants/roles';
import { useDashboard, useHotspots, useOverview } from '@/hooks/useAnalytics';
import { useReportFilters } from '@/hooks/useReportFilters';
import { useRole } from '@/lib/auth/permissions';
import type { OverviewEnvelope } from '@/types';
import { duration } from '@/utils/date';
import { belowTarget, formatRating, plural, roundPct } from '@/utils/format';

const PANEL_ID = 'report';
const Failed = ({ retry }: { retry: () => void }) => <LoadFailed title="Could not load the report" retry={retry} />;

/** Reports over a period: an overview, and for who reads every campus, how good the service was and which buildings keep breaking. */
export default function ReportsPage() {
  const role = useRole() ?? 'hos';
  const { tab, setTab, params } = useReportFilters();
  const overview = useOverview(params);
  const shown = EVERY_CAMPUS_ROLES.includes(role) ? tab : 'overview';
  const body = shown === 'buildings' ? <Buildings /> : overview.data ? (
    shown === 'overview' ? <Overview data={overview.data} /> : <Quality data={overview.data} />
  ) : overview.error ? <Failed retry={overview.refetch} /> : <SkeletonRows label="Loading the report…" />;
  if (!EVERY_CAMPUS_ROLES.includes(role)) return body;
  return (
    <>
      <PageTabs><TabBar tabs={REPORT_TABS} active={tab} onSelect={setTab} panelId={PANEL_ID} label="Report" /></PageTabs>
      <div id={PANEL_ID} role="tabpanel" aria-labelledby={`${PANEL_ID}-tab-${tab}`}>{body}</div>
    </>
  );
}

function Overview({ data }: { data: OverviewEnvelope }) {
  const role = useRole() ?? 'hos';
  const { campus } = useReportFilters();
  const { totals: t, tables, target_pct: target } = data;
  const last = tables.campus ? { title: 'By campus', noun: 'Campus', rows: tables.campus } : tables.technician && { title: 'By technician', noun: 'Technician', rows: tables.technician };
  return (
    <PageBody>
      <Figures figures={[
        { label: 'Raised', value: t.total },
        { label: 'Resolved', value: t.settled },
        { label: 'On hold now', value: t.on_hold, to: sectionHref(role, 'tickets', { show: 'pending', campus }) },
        { label: 'On time', value: roundPct(t.resolution_sla_pct), alert: belowTarget(t.resolution_sla_pct, target, t.settled) },
        { label: 'Time to fix', value: duration(t.resolution_seconds_avg) },
        { label: 'Rating', value: formatRating(t.rating_avg) },
      ]} />
      <Columns shape="even" height="same">
        <Panel title={`Raised and resolved, ${TREND_TITLE[data.trend.bucket]}`}><TrendChart rows={data.trend.rows} bucket={data.trend.bucket} height="fill" /></Panel>
        <Panel title="By section"><StandingTable label="By section" noun="Section" rows={tables.trade ?? []} target={target} /></Panel>
      </Columns>
      {last && <Panel title={last.title}><StandingTable label={last.title} noun={last.noun} rows={last.rows} target={target} /></Panel>}
    </PageBody>
  );
}

const BY = [{ key: 'trade', label: 'Section' }, { key: 'campus', label: 'Campus' }] as const;

function Quality({ data }: { data: OverviewEnvelope }) {
  const role = useRole() ?? 'manager';
  const { campus } = useReportFilters();
  const notes = useDashboard().data?.notes;
  const [by, setBy] = useState<'trade' | 'campus'>('trade');
  const { totals: t, tables, target_pct: target } = data;
  // A report on one campus has no campuses to set side by side.
  const shown = tables.campus ? by : 'trade';
  return (
    <PageBody>
      <Figures figures={[
        { label: 'Resolved on time', value: roundPct(t.resolution_sla_pct), small: `${t.met} of ${t.measurable}`, alert: belowTarget(t.resolution_sla_pct, target, t.settled) },
        { label: 'Resolved late', value: t.missed, alert: t.missed > 0 },
        { label: 'Open and overdue', value: t.overdue, small: 'right now', alert: t.overdue > 0, to: sectionHref(role, 'tickets', { show: 'overdue', campus }) },
        { label: 'Time to fix', value: duration(t.resolution_seconds_avg), small: 'on average' },
        { label: 'Rating', value: formatRating(t.rating_avg), small: plural(t.rating_count, 'rating') },
      ]} />
      <Panel title="How each one did" right={tables.campus && <Segmented label="Show" options={BY} value={by} onChange={setBy} />}>
        <StandingTable label="How each one did" noun={shown === 'trade' ? 'Section' : 'Campus'} rows={tables[shown] ?? []} target={target} />
      </Panel>
      {notes && <ThingsToNote notes={notes} />}
    </PageBody>
  );
}

function Buildings() {
  const role = useRole() ?? 'manager';
  const { params } = useReportFilters();
  const { data, error, refetch } = useHotspots(params);
  if (!data) return error ? <Failed retry={refetch} /> : <SkeletonRows label="Loading the report…" />;
  const { types, rows } = data.grid;
  const most = Math.max(1, ...rows.flatMap((r) => r.counts));
  return (
    <PageBody>
      <Figures figures={[
        { label: 'Buildings with repeats', value: data.with_repeats, small: `of ${data.with_tickets}` },
        { label: 'Busiest building', value: data.busiest?.count ?? '-', small: data.busiest ? `${data.busiest.name}, ${data.busiest.campus}` : undefined },
        { label: 'Most reported', value: data.most_reported?.count ?? '-', small: data.most_reported?.name },
      ]} />
      <Columns shape="wide left" height="as left">
        <Panel title="Buildings with the most tickets">
          <FigureTable label="Buildings with the most tickets" rows={data.buildings} rowKey={(b) => b.id} columns={[
            { header: 'Building', cell: (b) => <Link to={sectionHref(role, 'facilities', { open: b.id })} className="hover:underline">{b.name}</Link> },
            { header: 'Campus', cell: (b) => b.campus },
            { header: 'Tickets', cell: (b) => b.tickets },
            { header: 'Most reported', cell: (b) => b.top_issue?.name ?? '-' },
            { header: 'Times', cell: (b) => b.top_issue?.count ?? 0 },
          ]} />
        </Panel>
        <Panel title="Same section, same building">
          {data.repeats.map((r) => (
            <PanelRow key={`${r.facility}:${r.trade_id}`} title={r.building} sub={`${r.trade}, ${r.campus}`} right={<b className="tabular-nums">{r.count}</b>}
              to={sectionHref(role, 'tickets', { building: r.facility, trade: r.trade_id })} />
          ))}
          {data.repeats.length === 0 && <PanelEmpty>Nothing came back three times.</PanelEmpty>}
        </Panel>
      </Columns>
      <Panel title="Tickets by section and building type">
        <HeatGrid label="Tickets by section and building type" rows={rows.map((r) => r.trade)} columns={types}
          cell={(i, j) => { const n = rows[i].counts[j]; return { text: String(n), says: plural(n, 'ticket'), share: n / most }; }}
          all={(i) => String(rows[i].counts.reduce((sum, n) => sum + n, 0))} />
      </Panel>
    </PageBody>
  );
}
