import { useNavigate } from 'react-router-dom';
import { Check, Clock, Inbox, Pause, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StatCardRow, type StatCardProps } from '@/components/shared/data/StatCard';
import { Panel } from '@/components/shared/data/Panel';
import { DayBars } from '@/components/shared/data/DayBars';
import { FigureTable, type FigureColumn } from '@/components/shared/data/FigureTable';
import RangeSelector from '@/components/shared/data/RangeSelector';
import ReportDownloads from '@/components/shared/data/ReportDownloads';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { useOverview } from '@/hooks/useAnalytics';
import { useCampuses } from '@/hooks/useOrganizations';
import { useCatalog } from '@/hooks/useCatalogue';
import { useReportFilters } from '@/hooks/useReportFilters';
import { useRole } from '@/lib/auth/permissions';
import { cn } from '@/lib/utils';
import { periodBefore, periodParams, type ReportPeriod } from '@/constants/analytics';
import { EVERY_CAMPUS_ROLES } from '@/constants/roles';
import { sectionHref } from '@/constants/roleNav';
import { formatSeconds } from '@/utils/date';
import { belowTarget, formatPct as pct } from '@/utils/format';
import type { OverviewEnvelope, OverviewInsight } from '@/types';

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
 * `/analytics/overview/`; a campus narrows all of it.
 */
export default function ReportsPage() {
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
            <DayBars size="short" loading={loading} bars={trend?.map((t, i) => ({ label: barLabel(t.bucket, params.bucket, i), raised: t.total, resolved: t.settled })) ?? null} />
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

/** The header's line: what the report covers, the campus picked or every one the role reads. */
export function ReportsLine({ where }: { where: string }) {
  const { campus } = useReportFilters();
  const { campuses } = useCampuses({ enabled: campus != null });
  const picked = campuses.find((c) => c.id === campus)?.name;
  return <>{picked ?? where}, against the period before</>;
}

/** The header's controls: the campus, for a role that reads every campus, the period, and the two downloads. */
export function ReportsActions() {
  const role = useRole() ?? 'hos';
  const { period, setPeriod, campus, setCampus } = useReportFilters();
  const everyCampus = EVERY_CAMPUS_ROLES.includes(role);
  const { campuses } = useCampuses({ enabled: everyCampus });
  const navigate = useNavigate();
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
      {/* The admin has no Feedback item: the ratings by section are reached from here. */}
      {role === 'admin' && <Button variant="outline" className="h-8 px-3 text-ui font-semibold" onClick={() => navigate(sectionHref('admin', 'sectionRatings'))}>Ratings by section</Button>}
      <RangeSelector value={period} onChange={setPeriod} fiscal />
      <ReportDownloads role={role} params={{ ...periodParams(period), campus: campus ?? undefined }} />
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

/** A bar's label: the day, "Week 2", or the month. */
function barLabel(iso: string, bucket: string, i: number): string {
  if (bucket === 'week') return `Week ${i + 1}`;
  return new Date(iso).toLocaleDateString('en-US', bucket === 'month' ? { month: 'short' } : { month: 'short', day: 'numeric' });
}

/** A trade's icon by its name, as the catalogue spells it. */
function useTradeCodes() {
  const catalog = useCatalog().data ?? [];
  return (name: string) => catalog.find((t) => t.name === name)?.code;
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
