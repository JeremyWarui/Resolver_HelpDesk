import { Pause } from 'lucide-react';
import { Pill } from '@/components/shared/ticket/Pill';
import { StatCardRow, periodFigures, type StatCardItem } from '@/components/shared/data/StatCard';
import { Panel } from '@/components/shared/data/Panel';
import { DayBars } from '@/components/shared/data/DayBars';
import { FigureTable, OnTime, type FigureColumn } from '@/components/shared/data/FigureTable';
import { TabBar } from '@/components/shared/data/TabBar';
import HeaderSelect from '@/components/shared/data/HeaderSelect';
import RangeSelector from '@/components/shared/data/RangeSelector';
import ReportDownloads from '@/components/shared/data/ReportDownloads';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { useHotspots, useOverview, useQuality } from '@/hooks/useAnalytics';
import { useCampuses } from '@/hooks/useOrganizations';
import { useTradeCodes, useTrades } from '@/hooks/useCatalogue';
import { useReportFilters } from '@/hooks/useReportFilters';
import { useRole } from '@/lib/auth/permissions';
import { cn } from '@/lib/utils';
import { periodBefore, periodParams, REPORT_TABS, type ReportPeriod } from '@/constants/analytics';
import { EVERY_CAMPUS_ROLES } from '@/constants/roles';
import { bucketLabel } from '@/utils/date';
import { formatRating } from '@/utils/format';
import type { OverviewEnvelope, OverviewInsight } from '@/types';
import FacilityHotspotsPage from './FacilityHotspotsPage';
import ServiceQualityPage from './ServiceQualityPage';

/** Each kind of attention, by the words and colours of its pill. */
const KIND: Record<OverviewInsight['kind'], { text: string; pill: string }> = {
  campus: { text: 'Campus', pill: 'bg-pill-overdue-bg text-pill-overdue' },
  trade: { text: 'Section', pill: 'bg-pill-progress-bg text-pill-progress' },
  technician: { text: 'Technician', pill: 'bg-pill-hold-bg text-pill-hold' },
  staffing: { text: 'Staffing', pill: 'bg-pill-progress-bg text-pill-progress' },
  facility: { text: 'Facility', pill: 'bg-pill-open-bg text-pill-open' },
  escalated: { text: 'Escalated', pill: 'bg-pill-overdue-bg text-pill-overdue' },
};

type TradeRow = OverviewEnvelope['trades'][number];

/** The Reports page. The admin and manager have three tabs (`REPORT_TABS`); the HOD and HOS see the overview alone. */
export default function ReportsPage() {
  const role = useRole() ?? 'hos';
  const { tab, setTab } = useReportFilters();
  const tabs = REPORT_TABS[role];
  if (!tabs) return <OverviewReport />;
  return (
    <div className="flex flex-col gap-4 px-5 pt-2.5 pb-4">
      <TabBar tabs={tabs} active={tab} onSelect={setTab} panelId="report" label="Report" className="px-0" />
      <div id="report" role="tabpanel" aria-labelledby={`report-tab-${tab}`}>
        {tab === 'hotspots' ? <FacilityHotspotsPage /> : tab === 'overview' ? <OverviewReport inTab /> : <ServiceQualityPage />}
      </div>
    </div>
  );
}

/**
 * The period against the one before, what needs attention, and each section's figures.
 * `inTab` drops the page padding, which the tab already has.
 */
function OverviewReport({ inTab = false }: { inTab?: boolean }) {
  const { period, campus } = useReportFilters();
  const params = periodParams(period);
  const { data, loading, error } = useOverview({ ...params, campus: campus ?? undefined });
  const codeOf = useTradeCodes();

  const pad = inTab ? '' : 'px-5 py-4';
  if (error) return <div className={pad}><EmptyState kind="error" title="The report could not be loaded" body="Try again in a moment." /></div>;
  const trend = data?.trend;
  const columns: FigureColumn<TradeRow>[] = [
    { header: 'Section', track: 'minmax(0,1.2fr)', cell: (r) => <TradeBadge code={codeOf(r.label)} name={r.label} /> },
    { header: 'Raised', track: 'minmax(0,1fr)', right: true, cell: (r) => r.total },
    { header: 'Resolved', track: 'minmax(0,1fr)', right: true, cell: (r) => r.settled },
    { header: 'On time', track: 'minmax(0,1fr)', right: true, cell: (r) => <OnTime row={r} target={data?.target_pct} /> },
    { header: 'Rating', track: 'minmax(0,1fr)', right: true, cell: (r) => formatRating(r.rating_avg, false) },
  ];

  return (
    <div className={cn('flex flex-col gap-3.5', pad)}>
      <StatCardRow cards={cards(data, period)} loading={loading} />
      <div className="grid items-start gap-3.5 lg:grid-cols-2">
        <div className="flex flex-col gap-3.5">
          <Panel title="Needs your attention">
            {!data ? <SkeletonRows label="Loading…" className="border-t border-divider" /> : <Attention data={data} />}
          </Panel>
          <Panel title={`Raised and resolved, ${params.bucket} by ${params.bucket}`}>
            <DayBars size="short" loading={loading} bars={trend?.map((t, i) => ({ label: bucketLabel(t.bucket, params.bucket, i), raised: t.total, resolved: t.settled })) ?? null} />
          </Panel>
        </div>
        <Panel title="By section">
          <FigureTable label="By section" columns={columns} rows={data?.trades ?? null} rowKey={(r) => r.key}
            empty={{ title: 'Nothing raised in the period', body: 'Each section shows here once jobs are raised in it.' }} />
        </Panel>
      </div>
    </div>
  );
}

/** The header's line: what the report covers, and its period. */
export function ReportsLine({ where }: { where: string }) {
  const role = useRole() ?? 'hos';
  const { campus, tab } = useReportFilters();
  const { campuses } = useCampuses({ enabled: campus != null });
  const picked = campuses.find((c) => c.id === campus)?.name ?? where;

  if (!REPORT_TABS[role] || tab === 'overview') return <OverviewLine where={picked} campus={campus} />;
  return tab === 'hotspots' ? <HotspotsLine where={picked} /> : <QualityLine where={picked} />;
}

/** "Nairobi · 3 October to 31 December, against 5 July to 2 October". */
function OverviewLine({ where, campus }: { where: string; campus: number | null }) {
  const { period } = useReportFilters();
  const { data } = useOverview({ ...periodParams(period), campus: campus ?? undefined });
  return <>{where}{data && ` · ${data.period_label}, against ${data.previous_label}`}</>;
}

/** "Every campus, Plumbing · July to September 2026, against April to June 2026". */
function QualityLine({ where }: { where: string }) {
  const { data } = useQuality(useReportFilters().params);
  const covers = data?.trade ? `${where}, ${data.trade.name}` : where;
  return <>{covers}{data && ` · ${data.period_label}, against ${data.previous_label}`}</>;
}

/** "Every campus, Plumbing · July to September 2026". */
function HotspotsLine({ where }: { where: string }) {
  const { params } = useReportFilters();
  const { data } = useHotspots(params);
  const trade = useTrades().trades.find((t) => t.id === params.trade)?.name;
  return <>{trade ? `${where}, ${trade}` : where}{data && ` · ${data.period_label}`}</>;
}

/** The header's controls: the campus, for a role that reads every campus, the trade on Service quality, the period, and the two downloads. */
export function ReportsActions() {
  const role = useRole() ?? 'hos';
  const { period, setPeriod, campus, setCampus, trade, setTrade, params, tab } = useReportFilters();
  const everyCampus = EVERY_CAMPUS_ROLES.includes(role);
  // The overview covers every trade, so only Service quality and Facilities offer one.
  const quality = !!REPORT_TABS[role] && tab !== 'overview';
  const { campuses } = useCampuses({ enabled: everyCampus });
  const { trades } = useTrades();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {everyCampus && (
        <HeaderSelect label="Campus" value={campus ? String(campus) : 'all'} onChange={(v) => setCampus(v === 'all' ? null : Number(v))}
          options={[{ value: 'all', label: 'All campuses' }, ...campuses.map((c) => ({ value: String(c.id), label: c.name }))]} />
      )}
      {quality && (
        <HeaderSelect label="Section" value={trade ? String(trade) : 'all'} onChange={(v) => setTrade(v === 'all' ? null : Number(v))}
          options={[{ value: 'all', label: 'All sections' }, ...trades.map((t) => ({ value: String(t.id), label: t.name }))]} />
      )}
      <RangeSelector value={period} onChange={setPeriod} />
      <ReportDownloads role={role} params={{ ...periodParams(period), campus: params.campus }} />
    </div>
  );
}

/** What needs attention this period: the server's findings, worst first. */
function Attention({ data }: { data: OverviewEnvelope }) {
  if (data.insights.length === 0) {
    return <div className="border-t border-divider"><EmptyState kind="done" title="Nothing needs attention" body="Nothing is below target this period." /></div>;
  }
  return (
    <ul>
      {data.insights.map((i) => (
        <li key={`${i.kind}:${i.text}`} className="flex items-center gap-3 border-t border-divider px-4 py-3 text-ui leading-natural">
          <Pill colours={KIND[i.kind].pill} shape="label" className="w-19">{KIND[i.kind].text}</Pill>
          <span className="flex-1">{i.text}</span>
        </li>
      ))}
    </ul>
  );
}

function cards(data: OverviewEnvelope | null, period: ReportPeriod): StatCardItem[] {
  const f = periodFigures(data?.current, data?.previous, periodBefore(period));
  const held = (data?.bottlenecks ?? []).reduce((sum, row) => sum + row.total, 0);
  return [
    f.raised,
    f.resolved,
    { id: 'held', label: 'On hold now', value: held, detail: 'paused right now', icon: Pause, tone: 'violet' },
    f.onTime,
    f.time,
    f.rating,
  ];
}
