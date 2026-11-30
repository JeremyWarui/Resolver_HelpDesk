import { Check, Clock, Inbox, Pause, Star } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StatCardRow, type StatCardProps } from '@/components/shared/data/StatCard';
import { Panel } from '@/components/shared/data/Panel';
import { DayBars } from '@/components/shared/data/DayBars';
import { FigureTable, type FigureColumn } from '@/components/shared/data/FigureTable';
import { TabBar } from '@/components/shared/data/TabBar';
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
import { bucketLabel, formatSeconds } from '@/utils/date';
import { belowTarget, formatPct as pct } from '@/utils/format';
import type { OverviewEnvelope, OverviewInsight, QualityParams } from '@/types';
import FacilityHotspotsPage from './FacilityHotspotsPage';
import ServiceQualityPage from './ServiceQualityPage';

/** Each kind of attention, by the words and colours of its pill. */
const KIND: Record<OverviewInsight['kind'], { text: string; pill: string }> = {
  campus: { text: 'Campus', pill: 'bg-pill-overdue-bg text-pill-overdue' },
  trade: { text: 'Trade', pill: 'bg-pill-progress-bg text-pill-progress' },
  technician: { text: 'Technician', pill: 'bg-pill-hold-bg text-pill-hold' },
  staffing: { text: 'Staffing', pill: 'bg-pill-progress-bg text-pill-progress' },
  facility: { text: 'Facility', pill: 'bg-pill-open-bg text-pill-open' },
  escalated: { text: 'Escalated', pill: 'bg-pill-overdue-bg text-pill-overdue' },
};

type TradeRow = OverviewEnvelope['trades'][number];

/**
 * The Reports page of the admin, manager, HOD and HOS (A2): the period against
 * the one before, what needs attention, raised and resolved over the period,
 * and each section's figures. The period and campus are the header's
 * (`ReportsActions`), held in the address. Every figure comes from
 * `/analytics/overview/`; a campus narrows all of it. A role with tabs in
 * `REPORT_TABS` reads them instead.
 */
export default function ReportsPage() {
  const role = useRole() ?? 'hos';
  const { tab, setTab } = useReportFilters();
  const tabs = REPORT_TABS[role];
  if (!tabs) return <OverviewReport />;
  return (
    <div className="flex flex-col gap-4 px-5 pt-2.5 pb-4">
      <TabBar tabs={tabs} active={tab} onSelect={setTab} panelId="report" label="Report" className="px-0" />
      <div id="report" role="tabpanel" aria-labelledby={`report-tab-${tab}`}>{tab === 'hotspots' ? <FacilityHotspotsPage /> : <ServiceQualityPage />}</div>
    </div>
  );
}

/** A2: the HOD's and HOS's report. */
function OverviewReport() {
  const { period, campus } = useReportFilters();
  const params = periodParams(period);
  const { data, loading, error } = useOverview({ ...params, ...(campus ? { campus } : {}) });
  const codeOf = useTradeCodes();

  if (error) return <div className="px-5 py-4"><EmptyState kind="error" title="The report could not be loaded" body="Try again in a moment." /></div>;
  const trend = data?.trend;
  const columns: FigureColumn<TradeRow>[] = [
    { header: 'Section', track: 'minmax(0,1.2fr)', cell: (r) => <TradeBadge code={codeOf(r.label)} name={r.label} /> },
    { header: 'Raised', track: 'minmax(0,1fr)', right: true, cell: (r) => r.total },
    { header: 'Resolved', track: 'minmax(0,1fr)', right: true, cell: (r) => r.settled },
    { header: 'On time', track: 'minmax(0,1fr)', right: true, cell: (r) => <span className={cn('font-semibold', belowTarget(r.resolution_sla_pct, data?.target_pct) && 'text-tone-red')}>{pct(r.resolution_sla_pct)}</span> },
    { header: 'Rating', track: 'minmax(0,1fr)', right: true, cell: (r) => (r.rating_avg == null ? '—' : r.rating_avg.toFixed(1)) },
  ];

  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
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

/** The header's line: what the report covers, the campus picked or every one the role reads; Service quality names its months. */
export function ReportsLine({ where }: { where: string }) {
  const role = useRole() ?? 'hos';
  const { campus } = useReportFilters();
  const { campuses } = useCampuses({ enabled: campus != null });
  const picked = campuses.find((c) => c.id === campus)?.name ?? where;
  if (REPORT_TABS[role]) return <QualityLine where={picked} />;
  return <>{picked}, against the period before</>;
}

/** "Every campus · July to September, against April to June", with the trade when one is picked;
 *  the facilities tab names its period alone. */
function QualityLine({ where }: { where: string }) {
  const { period, campus, trade, tab } = useReportFilters();
  const { days, fy, quarter } = periodParams(period);
  const params = { days, fy, quarter, campus: campus ?? undefined, trade: trade ?? undefined };
  if (tab === 'hotspots') return <HotspotsLine where={where} params={params} />;
  return <ServiceQualityLine where={where} params={params} />;
}

function ServiceQualityLine({ where, params }: { where: string; params: QualityParams }) {
  const { data } = useQuality(params);
  const covers = [where, data?.trade?.name].filter(Boolean).join(', ');
  return <>{covers}{data ? ` · ${data.period_label}, against ${data.previous_label}` : ''}</>;
}

function HotspotsLine({ where, params }: { where: string; params: QualityParams }) {
  const { data } = useHotspots(params);
  const trade = useTrades().trades.find((t) => t.id === params.trade)?.name;
  return <>{[where, trade].filter(Boolean).join(', ')}{data ? ` · ${data.period_label}` : ''}</>;
}

/** The header's controls: the campus, for a role that reads every campus, the trade on Service quality, the period, and the two downloads. */
export function ReportsActions() {
  const role = useRole() ?? 'hos';
  const { period, setPeriod, campus, setCampus, trade, setTrade } = useReportFilters();
  const everyCampus = EVERY_CAMPUS_ROLES.includes(role);
  const quality = !!REPORT_TABS[role];
  const { campuses } = useCampuses({ enabled: everyCampus });
  const { trades } = useTrades();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {everyCampus && (
        <Select value={campus ? String(campus) : 'all'} onValueChange={(v) => setCampus(v === 'all' ? null : Number(v))}>
          <SelectTrigger aria-label="Campus" className="h-8 w-auto gap-2 rounded-lg border-control-border px-3 text-ui font-semibold shadow-none">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="all">All campuses</SelectItem>
            {campuses.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      {quality && (
        <Select value={trade ? String(trade) : 'all'} onValueChange={(v) => setTrade(v === 'all' ? null : Number(v))}>
          <SelectTrigger aria-label="Trade" className="h-8 w-auto gap-2 rounded-lg border-control-border px-3 text-ui font-semibold shadow-none">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="all">All trades</SelectItem>
            {trades.map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      <RangeSelector value={period} onChange={setPeriod} fiscal />
      <ReportDownloads role={role} kind={quality ? 'management' : 'report'}
        params={{ ...periodParams(period), campus: campus ?? undefined, trade: quality ? trade ?? undefined : undefined }} />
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
          <span className={cn('w-19 shrink-0 rounded-full px-2.5 py-0.75 text-center text-xs leading-natural font-bold', KIND[i.kind].pill)}>{KIND[i.kind].text}</span>
          <span className="flex-1">{i.text}</span>
        </li>
      ))}
    </ul>
  );
}

function cards(data: OverviewEnvelope | null, period: ReportPeriod): (StatCardProps & { id: string })[] {
  const c = data?.current;
  const p = data?.previous;
  const before = periodBefore(period);
  const held = (data?.bottlenecks ?? []).reduce((sum, row) => sum + row.total, 0);
  return [
    { id: 'raised', label: 'Raised', value: c?.total ?? 0, detail: `${p?.total ?? 0} ${before}`, icon: Inbox, tone: 'blue' },
    { id: 'resolved', label: 'Resolved', value: c?.settled ?? 0, detail: `${p?.settled ?? 0} ${before}`, icon: Check, tone: 'green' },
    { id: 'held', label: 'On hold now', value: held, detail: 'paused right now', icon: Pause, tone: 'violet' },
    { id: 'on-time', label: 'On time', value: pct(c?.resolution_sla_pct), detail: `${pct(p?.resolution_sla_pct)} ${before}`, icon: Check, tone: 'green' },
    { id: 'fix', label: 'Time to resolve', value: formatSeconds(c?.resolution_seconds_avg ?? null), detail: `${formatSeconds(p?.resolution_seconds_avg ?? null)} ${before}`, icon: Clock, tone: 'violet' },
    { id: 'rating', label: 'Rating', value: c?.rating_avg == null ? '—' : `${c.rating_avg.toFixed(1)} ★`, detail: `${c?.rating_count ?? 0} ratings`, icon: Star, tone: 'gold' },
  ];
}
