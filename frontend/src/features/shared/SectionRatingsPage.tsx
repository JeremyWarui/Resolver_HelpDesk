import { useQuery } from '@tanstack/react-query';
import { ArrowUp, Clock, Info, Star } from 'lucide-react';
import { StatCard } from '@/components/shared/data/StatCard';
import { Panel } from '@/components/shared/data/Panel';
import { Initials } from '@/components/shared/data/Initials';
import { FigureTable, type FigureColumn } from '@/components/shared/data/FigureTable';
import PeriodPicker from '@/components/shared/data/PeriodPicker';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { Stars } from '@/components/shared/ticket/Stars';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { getSectionRatings, type LowTechnician } from '@/lib/api/tickets';
import { useReportFilters } from '@/hooks/useReportFilters';
import { cn } from '@/lib/utils';
import { periodFromKey, periodKey, periodLabel, periodParams } from '@/constants/analytics';
import { personColour } from '@/constants/colors';

/** The bands a section's average falls in: the cell's colours, and the key under the grid. */
const BANDS = [
  { from: 4.4, label: '4.4 and up', cell: 'bg-pill-resolved-bg text-pill-resolved' },
  { from: 4.1, label: '4.1 to 4.3', cell: 'bg-heat-fair text-pill-resolved' },
  { from: 3.9, label: '3.9 to 4.0', cell: 'bg-pill-progress-bg text-pill-progress' },
  { from: 0, label: 'below 3.9', cell: 'bg-pill-overdue-bg text-pill-overdue' },
] as const;
const band = (v: number) => BANDS.find((b) => v >= b.from)!;

/** The periods the grid reads over. */
const PERIODS = ['month', 'quarter', 'year'] as const;

/** An average with its stars: "4.4 ★★★★☆". */
const Average = ({ value }: { value: number }) => (
  <span className="inline-flex items-center gap-1.5"><span className="text-sm font-bold tabular-nums">{value.toFixed(1)}</span><Stars value={Math.round(value)} size="sm" /></span>
);

/**
 * Average stars from requesters by section and campus (R2), for the
 * administration: where the work is rated well and where it is not, and the
 * technicians under the line. Every job on a job card is rated on its own.
 */
export default function SectionRatingsPage() {
  const { period, setPeriod } = useReportFilters();
  const { data, isLoading, error } = useQuery({ queryKey: ['tickets', 'feedback', 'sections', periodKey(period)], queryFn: () => getSectionRatings(periodParams(period)) });

  if (error) return <div className="px-5 py-4"><EmptyState kind="error" title="The ratings could not be loaded" body="Try again in a moment." /></div>;
  const grid = data && { gridTemplateColumns: `170px repeat(${data.campuses.length}, minmax(0,1fr)) 110px` };
  const lowColumns: FigureColumn<LowTechnician>[] = [
    {
      header: 'Technician', track: 'minmax(0,1.4fr)', cell: (t) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <Initials name={t.full_name} className={cn('size-7.5 text-xs font-bold text-white', personColour(t.id))} />
          <span className="flex min-w-0 flex-col"><span className="truncate font-semibold">{t.full_name}</span><span className="truncate text-xs text-text-muted">{t.trade} · {t.campus}</span></span>
        </span>
      ),
    },
    { header: 'Average', track: '140px', cell: (t) => <Average value={t.average} /> },
    { header: 'Rated', track: '120px', cell: (t) => <span className="tabular-nums">{t.count} rated</span> },
    { header: 'Low', track: '90px', cell: (t) => <span className="font-semibold text-tone-red">{t.low} low</span> },
  ];

  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <StatCard icon={Star} tone="gold" label="Across KSG" loading={isLoading} value={data?.average != null ? `${data.average.toFixed(1)} ★` : '—'} detail={`${(data?.count ?? 0).toLocaleString('en-KE')} rated jobs ${periodLabel(period).toLowerCase()}`} />
        <StatCard icon={ArrowUp} tone="green" label="Best section" loading={isLoading} value={data?.best?.trade ?? '—'} detail={data?.best ? `${data.best.average.toFixed(1)} average` : undefined} />
        <StatCard icon={Info} tone="red" label="Needs attention" loading={isLoading} alert={!!data?.worst} value={data?.worst ? `${data.worst.trade}, ${data.worst.campus}` : '—'} detail={data?.worst ? `${data.worst.average.toFixed(1)} average · ${data.worst.count} jobs` : undefined} />
        <StatCard icon={Clock} tone="amber" label="Waiting for a rating" loading={isLoading} warn value={data?.waiting.count ?? '—'} detail={data ? `across ${data.waiting.campuses} campuses` : undefined} />
      </div>

      <Panel title="Average rating by section and campus" right={(
        <PeriodPicker label="Ratings period" value={period.kind === 'range' ? period.key : 'quarter'}
          onChange={(v) => setPeriod(periodFromKey(v))} options={PERIODS.map((p) => ({ value: p, label: `This ${p}` }))} />
      )}>
        {!data || !grid ? <SkeletonRows label="Loading…" /> : (
          <div role="table" aria-label="Average rating by section and campus" className="flex flex-col">
            <div role="row" style={grid} className="grid gap-2 px-4 pb-2 text-xs font-medium text-text-muted">
              <span role="columnheader">Section</span>
              {data.campuses.map((c) => <span key={c.id} role="columnheader" className="text-center">{c.name}</span>)}
              <span role="columnheader" className="text-center">All campuses</span>
            </div>
            {data.rows.map((r) => (
              <div key={r.trade.id} role="row" style={grid} className="grid items-center gap-2 px-4 py-1">
                <span role="rowheader"><TradeBadge code={r.trade.code} name={r.trade.name} /></span>
                {r.cells.map((c, i) => (
                  <span key={data.campuses[i].id} role="cell" className={cn('flex h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-bold tabular-nums',
                    c == null ? 'text-xs font-normal text-text-muted' : c.count < data.enough ? 'bg-row-group text-text-muted' : band(c.average).cell)}>
                    {c == null ? 'No jobs' : <>{c.average.toFixed(1)}<span className="text-xs font-normal opacity-75">· {c.count}</span></>}
                  </span>
                ))}
                <span role="cell" className="flex justify-center">{r.average == null ? '—' : <Average value={r.average} />}</span>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-3.5 px-4 pt-3 pb-3.5 text-xs text-text-muted">
              {BANDS.map((b) => <span key={b.label} className="inline-flex items-center gap-1.5"><span className={cn('size-3 rounded-[3px]', b.cell.split(' ')[0])} aria-hidden />{b.label}</span>)}
              <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-[3px] bg-row-group" aria-hidden />fewer than {data.enough} ratings</span>
              <span className="flex-1" />
              Average stars and how many rated · each job on a job card is rated on its own
            </div>
          </div>
        )}
      </Panel>

      <Panel title={`Technicians below ${data?.below ?? '—'}`}>
        <FigureTable label="Technicians below the line" columns={lowColumns} rows={data?.low_technicians ?? null} rowKey={(t) => t.id} tall
          empty={{ title: 'Nobody under the line', body: 'Every technician rated in the period averages above it.' }} />
      </Panel>
    </div>
  );
}

/** The page's header line: "All campuses · July to September". */
export function SectionRatingsLine() {
  const { period } = useReportFilters();
  const { data } = useQuery({ queryKey: ['tickets', 'feedback', 'sections', periodKey(period)], queryFn: () => getSectionRatings(periodParams(period)) });
  return <>All campuses{data ? ` · ${data.period_label}` : ''}</>;
}
