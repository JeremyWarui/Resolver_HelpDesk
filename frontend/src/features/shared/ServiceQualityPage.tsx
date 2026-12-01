import { useState } from 'react';
import { Check, Clock, Inbox, Star } from 'lucide-react';
import { StatCardRow, type StatCardProps } from '@/components/shared/data/StatCard';
import { Panel } from '@/components/shared/data/Panel';
import { DayBars } from '@/components/shared/data/DayBars';
import { FigureTable, type FigureColumn } from '@/components/shared/data/FigureTable';
import { FilterPills } from '@/components/shared/data/FilterPills';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { useQuality } from '@/hooks/useAnalytics';
import { useTradeCodes } from '@/hooks/useCatalogue';
import { useReportFilters } from '@/hooks/useReportFilters';
import { cn } from '@/lib/utils';
import { periodParams } from '@/constants/analytics';
import { pastTarget } from '@/utils/date';
import type { QualityEnvelope, QualityFinding, QualityRow } from '@/types';

/** Each kind of finding, by the words and colours of its pill. */
const FINDING: Record<QualityFinding['kind'], { text: string; pill: string }> = {
  improving: { text: 'Improving', pill: 'bg-pill-resolved-bg text-pill-resolved' },
  on_target: { text: 'On target', pill: 'bg-pill-resolved-bg text-pill-resolved' },
  steady: { text: 'Steady', pill: 'bg-subtle text-text-body' },
  unsettled: { text: 'Not settled', pill: 'bg-pill-progress-bg text-pill-progress' },
  slipping: { text: 'Slipping', pill: 'bg-pill-overdue-bg text-pill-overdue' },
  below_target: { text: 'Below target', pill: 'bg-pill-overdue-bg text-pill-overdue' },
  satisfaction: { text: 'Satisfaction', pill: 'bg-pill-progress-bg text-pill-progress' },
  unrated: { text: 'Unrated', pill: 'bg-subtle text-text-body' },
  too_few: { text: 'Too early', pill: 'bg-subtle text-text-body' },
};

/** A share on time in the colour of how far it is from target: green at 80 and up, amber from 65. */
const shareTone = (pct: number) => (pct >= 80 ? { bar: 'bg-tone-green', text: 'text-green-ink' } : pct >= 65 ? { bar: 'bg-tone-gold', text: 'text-amber-ink' } : { bar: 'bg-tone-red', text: 'text-pill-overdue' });

const round = (pct: number | null | undefined) => (pct == null ? '—' : `${Math.round(pct)}%`);

/**
 * Service quality for management (M1), the admin's and manager's Reports: how
 * many requests came in and how many were resolved within target, how late the
 * rest were, what is open past target now, satisfaction, month by month and by
 * section or campus, and the sentences management reads first. Every figure and
 * sentence comes from `/analytics/quality/`; the header narrows it to a campus,
 * a trade and a period, and downloads the same.
 */
export default function ServiceQualityPage() {
  const { period, campus, trade } = useReportFilters();
  const params = periodParams(period);
  const { data, loading, error } = useQuality({ days: params.days, fy: params.fy, quarter: params.quarter, campus: campus ?? undefined, trade: trade ?? undefined });
  const [by, setBy] = useState<'section' | 'campus'>('section');
  const codeOf = useTradeCodes();

  if (error) return <EmptyState kind="error" title="The report could not be loaded" body="Try again in a moment." />;
  const columns: FigureColumn<QualityRow>[] = [
    by === 'section'
      ? { header: 'Section', track: 'minmax(0,1.3fr)', cell: (r) => <TradeBadge code={codeOf(r.label)} name={r.label} /> }
      : { header: 'Campus', track: 'minmax(0,1.3fr)', cell: (r) => <span className="font-medium">{r.label}</span> },
    { header: 'Requests', track: '60px', right: true, cell: (r) => r.requests },
    { header: 'Resolved', track: '60px', right: true, cell: (r) => r.resolved },
    { header: 'Within target', track: '96px', right: true, cell: (r) => <Share pct={r.within_pct} /> },
    { header: 'Open late', track: '60px', right: true, cell: (r) => <span className={cn('font-semibold', r.open_late ? 'text-tone-red' : 'text-text-muted')}>{r.open_late}</span> },
    {
      header: 'Rating', track: '80px', right: true, cell: (r) => (r.rating_avg == null ? '—' : (
        <span className="inline-flex items-center gap-1.5"><b className="font-bold">{r.rating_avg.toFixed(1)}</b><Star className="size-3.25 text-tone-gold" aria-hidden /><span className="text-xs text-text-muted">({r.rating_count})</span></span>
      )),
    },
  ];

  return (
    <div className="flex flex-col gap-3.5">
      <StatCardRow cards={cards(data)} loading={loading} />
      <div className="grid items-start gap-3.5 lg:grid-cols-2">
        <div className="flex flex-col gap-3.5">
          <Panel title="Requests and resolution within target, month by month">
            <DayBars size="medium" loading={loading} raised="Requests" resolved="Resolved within target" late="Resolved late" caption="· the % is resolved within target"
              bars={data?.months.map((m) => ({
                label: m.label,
                raised: m.total, resolved: m.met, late: m.missed, note: m.resolution_sla_pct == null ? undefined : round(m.resolution_sla_pct),
              })) ?? null} />
          </Panel>
          <Panel title="What management should know">
            {!data ? <SkeletonRows label="Loading…" className="border-t border-divider" /> : <Findings findings={data.findings} />}
          </Panel>
        </div>
        <Panel title={by === 'section' ? 'By section' : 'By campus'} right={(
          <FilterPills pills={[{ key: 'section', label: 'Section' }, { key: 'campus', label: 'Campus' }]} active={by} onChange={(k) => setBy(k as 'section' | 'campus')} />
        )}>
          <FigureTable label={by === 'section' ? 'By section' : 'By campus'} columns={columns} rows={data ? (by === 'section' ? data.sections : data.campuses) : null} rowKey={(r) => r.key}
            empty={{ title: 'Nothing raised in the period', body: 'Each section shows here once jobs are raised in it.' }} />
        </Panel>
      </div>
    </div>
  );
}

/** A share on time: a bar in its tone and the percentage. */
function Share({ pct }: { pct: number | null }) {
  if (pct == null) return <span className="text-text-muted">—</span>;
  const tone = shareTone(pct);
  return (
    <span className="inline-flex items-center gap-2">
      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-chip-border" aria-hidden><span className={cn('block h-full', tone.bar)} style={{ width: `${pct}%` }} /></span>
      <span className={cn('font-bold tabular-nums', tone.text)}>{round(pct)}</span>
    </span>
  );
}

/** The server's sentences for management, each under its kind. */
function Findings({ findings }: { findings: QualityFinding[] }) {
  if (findings.length === 0) {
    return <div className="border-t border-divider"><EmptyState kind="done" title="Nothing to report" body="Nothing was raised in the period." /></div>;
  }
  return (
    <ul>
      {findings.map((f) => (
        <li key={f.kind} className="flex items-start gap-3 border-t border-divider px-4 py-3 text-ui leading-normal">
          <span className={cn('mt-0.5 w-21 shrink-0 rounded-full py-0.75 text-center text-xs leading-natural font-bold', FINDING[f.kind].pill)}>{FINDING[f.kind].text}</span>
          <span className="flex-1">{f.text}</span>
        </li>
      ))}
    </ul>
  );
}

function cards(data: QualityEnvelope | null): (StatCardProps & { id: string })[] {
  const c = data?.cards;
  const before = c?.within_pct_before == null ? '' : ` · ${round(c.within_pct_before)} in ${data!.previous_label}`;
  return [
    { id: 'requests', label: 'Requests', value: c?.requests ?? 0, detail: `${c?.resolved ?? 0} resolved · ${c?.open ?? 0} still open`, icon: Inbox, tone: 'blue' },
    {
      id: 'within', label: 'Resolved within target', value: round(c?.within_pct), detail: `${c?.met ?? 0} of ${c?.measurable ?? 0}${before}`, icon: Check, tone: 'green',
      alert: c?.within_pct != null && c.within_pct < data!.target_pct,
    },
    {
      id: 'late', label: 'Resolved late', value: c?.late ?? 0, alert: !!c?.late, icon: Clock, tone: 'red',
      detail: c?.late_median_seconds == null ? 'none past target' : `median ${pastTarget(c.late_median_seconds)} past target`,
    },
    {
      id: 'overdue', label: 'Open past target', value: c?.overdue ?? 0, alert: !!c?.overdue, icon: Clock, tone: 'red',
      detail: c?.overdue_oldest_seconds == null ? 'none right now' : `oldest ${pastTarget(c.overdue_oldest_seconds)} past target`,
    },
    {
      id: 'satisfaction', label: 'Satisfaction', value: c?.rating_avg == null ? '—' : `${c.rating_avg.toFixed(1)} ★`, icon: Star, tone: 'gold',
      detail: `from ${c?.rating_count ?? 0} rating${c?.rating_count === 1 ? '' : 's'}${c?.rated_pct == null ? '' : ` · ${round(c.rated_pct)} of resolved`}`,
    },
  ];
}
