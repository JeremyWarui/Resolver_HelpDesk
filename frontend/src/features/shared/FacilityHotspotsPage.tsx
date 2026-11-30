import { useState } from 'react';
import { Building, Info, MapPin, Wrench, X } from 'lucide-react';
import { StatCardRow, type StatCardProps } from '@/components/shared/data/StatCard';
import { Panel } from '@/components/shared/data/Panel';
import { FigureTable, type FigureColumn } from '@/components/shared/data/FigureTable';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { SidePanel } from '@/components/layout/SidePanel';
import { Pill } from '@/components/shared/ticket/Pill';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { Button } from '@/components/ui/button';
import { useHotspots } from '@/hooks/useAnalytics';
import { useTradeCodes } from '@/hooks/useCatalogue';
import { useTickets } from '@/hooks/tickets/useTickets';
import { useReportFilters } from '@/hooks/useReportFilters';
import { cn } from '@/lib/utils';
import { periodParams } from '@/constants/analytics';
import { shortDateTime } from '@/utils/date';
import type { HotspotsEnvelope } from '@/types';

type FacilityRow = HotspotsEnvelope['facilities'][number];

/** A grid cell's shade, deeper with its share of the busiest cell: the action blue from a tenth to four fifths. */
const SHADES = ['bg-action/10', 'bg-action/20', 'bg-action/30', 'bg-action/40', 'bg-action/50', 'bg-action/60 text-white', 'bg-action/70 text-white', 'bg-action/80 text-white'] as const;
const shade = (n: number, most: number) => SHADES[Math.min(SHADES.length - 1, Math.max(0, Math.round((0.12 + 0.7 * (n / most)) * 10) - 1))];

/**
 * Facilities and recurring issues for management (M2), the admin's and
 * manager's second Reports tab: where the work keeps coming from, the same
 * issue at the same place again and again with what is suggested, and jobs by
 * kind of work and facility type. A facility row opens its job history beside
 * the table, read only. Every figure comes from `/analytics/hotspots/`.
 */
export default function FacilityHotspotsPage() {
  const { period, campus, trade } = useReportFilters();
  const { days, fy, quarter } = periodParams(period);
  const { data, loading, error } = useHotspots({ days, fy, quarter, campus: campus ?? undefined, trade: trade ?? undefined });
  const [open, setOpen] = useState<FacilityRow | null>(null);
  const codeOf = useTradeCodes();

  if (error) return <EmptyState kind="error" title="The report could not be loaded" body="Try again in a moment." />;
  const columns: FigureColumn<FacilityRow>[] = [
    {
      header: 'Facility', track: 'minmax(0,1.5fr)', cell: (f) => (
        <span className="flex min-w-0 flex-col leading-tight"><span className="truncate font-semibold">{f.name}</span><span className="truncate text-xs text-text-muted">{f.type}</span></span>
      ),
    },
    { header: 'Campus', track: '90px', cell: (f) => f.campus },
    { header: 'Jobs', track: '60px', right: true, cell: (f) => <b className="font-bold">{f.jobs}</b> },
    { header: 'Most frequent issue', track: 'minmax(0,1.6fr)', cell: (f) => <span className="leading-tight">{f.issue ? `${f.issue.name} ×${f.issue.count}` : '—'}</span> },
    {
      header: 'Repeats', track: '80px', right: true,
      cell: (f) => <span className={cn('font-bold', f.repeats >= 3 ? 'text-tone-red' : f.repeats ? 'text-amber-ink' : 'text-text-faint')}>{f.repeats || '—'}</span>,
    },
    { header: 'Last 4 months', track: '90px', cell: (f) => <Trend counts={f.trend} months={data?.trend_months ?? []} /> },
  ];

  return (
    <div className="flex flex-col gap-3.5">
      <StatCardRow cards={cards(data)} loading={loading} />
      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3.5">
          <Panel title="Facilities with the most jobs">
            <FigureTable label="Facilities with the most jobs" columns={columns} rows={data?.facilities ?? null} rowKey={(f) => f.id}
              onOpen={setOpen} current={open?.id ?? null}
              empty={{ title: 'No jobs in the period', body: 'Facilities show here once jobs are raised at them.' }} />
          </Panel>
          <Panel title="Jobs by kind of work and facility type">
            {!data ? <SkeletonRows label="Loading…" /> : <Grid grid={data.grid} codeOf={codeOf} />}
          </Panel>
        </div>
        <Panel title="Same issue, same place" right={<span className="text-xs text-text-muted">3 or more times in 90 days</span>}>
          {!data ? <SkeletonRows label="Loading…" className="border-t border-divider" /> : <Cases cases={data.cases} total={data.case_count} />}
        </Panel>
      </div>
      {/* Keyed by facility, so another's jobs never show under this one's name while its own load. */}
      {open && <History key={open.id} facility={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Jobs a month over the last four, the newest in full colour. */
function Trend({ counts, months }: { counts: number[]; months: string[] }) {
  const most = Math.max(1, ...counts);
  return (
    <span className="inline-flex h-5 items-end gap-0.75" role="img" aria-label={counts.map((n, i) => `${months[i]}: ${n}`).join(', ')}>
      {counts.map((n, i) => (
        <span key={i} className={cn('w-2 rounded-xs', i === counts.length - 1 ? 'bg-action' : 'bg-action/30')} style={{ height: `${Math.max(10, (n / most) * 100)}%` }} />
      ))}
    </span>
  );
}

/** Each issue back three or more times at one place, how often, where, and what is suggested; the rest are in the downloads. */
function Cases({ cases, total }: { cases: HotspotsEnvelope['cases']; total: number }) {
  if (cases.length === 0) {
    return <div className="border-t border-divider"><EmptyState kind="done" title="No issue keeps coming back" body="No issue came back three times at one place within 90 days." /></div>;
  }
  return (
    <ul>
      {cases.map((c) => (
        <li key={`${c.campus}:${c.facility}:${c.location}:${c.issue}:${c.span}`} className="flex flex-col gap-1 border-t border-divider px-4 py-3">
          <span className="flex items-center gap-2">
            <b className="flex-1 text-ui font-bold">{c.issue}</b>
            <span className="rounded-full bg-pill-overdue-bg px-2.25 py-0.5 text-xs font-bold text-pill-overdue">{c.span}</span>
          </span>
          <span className="text-xs text-text-muted">{c.facility}, {c.campus} · {c.location || 'no place given'}</span>
          <span className="text-xs text-text-body">{c.note}</span>
        </li>
      ))}
      {total > cases.length && (
        <li className="border-t border-divider px-4 py-3 text-xs text-text-muted">{total - cases.length} more in the Excel and PDF downloads.</li>
      )}
    </ul>
  );
}

/** Jobs by kind of work and facility type, each cell shaded by its share of the busiest. */
function Grid({ grid, codeOf }: { grid: HotspotsEnvelope['grid']; codeOf: (name: string) => string | undefined }) {
  if (grid.rows.length === 0) return <div className="border-t border-divider"><EmptyState kind="empty" title="No jobs in the period" body="The grid fills in as jobs are raised." /></div>;
  const most = Math.max(1, ...grid.rows.flatMap((r) => Object.values(r.jobs)));
  const template = { gridTemplateColumns: `120px repeat(${grid.types.length}, minmax(0,1fr))` };
  return (
    <div role="table" aria-label="Jobs by kind of work and facility type" className="flex flex-col gap-1.5 px-4 pb-3.5">
      <div role="row" style={template} className="grid gap-1.5 text-xs font-medium text-text-muted">
        <span role="columnheader"><span className="sr-only">Kind of work</span></span>
        {grid.types.map((t) => <span key={t} role="columnheader" className="text-center">{t}</span>)}
      </div>
      {grid.rows.map((r) => (
        <div key={r.trade} role="row" style={template} className="grid items-center gap-1.5">
          <span role="rowheader"><TradeBadge code={codeOf(r.trade)} name={r.trade} /></span>
          {grid.types.map((t) => {
            const n = r.jobs[t] ?? 0;
            return (
              <span key={t} role="cell" className={cn('flex h-7.5 items-center justify-center rounded-md text-xs font-bold tabular-nums', n ? shade(n, most) : 'text-text-faint')}>
                {n || '–'}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** One facility's jobs, newest first, read only. */
function History({ facility, onClose }: { facility: FacilityRow; onClose: () => void }) {
  const { tickets, totalTickets, loading } = useTickets({ facility: facility.id, ordering: '-created_at', page_size: 50 });
  return (
    <SidePanel labelledBy="facility-history" width="form" onClose={onClose} closeOnOutsideClick>
      <div className="flex items-start gap-3 border-b border-divider px-4.5 py-3.5">
        <span className="flex flex-1 flex-col gap-0.5">
          <h2 id="facility-history" className="text-lead font-bold">{facility.name}</h2>
          <span className="text-xs text-text-muted">{facility.type} · {facility.campus} · every job here, newest first{totalTickets > tickets.length ? `: the latest ${tickets.length} of ${totalTickets}` : ''}</span>
        </span>
        <Button variant="ghost" size="icon" className="size-8" onClick={onClose} aria-label="Close"><X className="size-4" /></Button>
      </div>
      {loading ? <SkeletonRows label="Loading…" /> : (
        <ul aria-label="Jobs at this facility" className="flex-1 overflow-y-auto">
          {tickets.map((t) => (
            <li key={t.id} className="flex flex-col gap-1 border-b border-divider px-4.5 py-3">
              <span className="flex items-center gap-2">
                <span className="flex-1 text-ui font-semibold">{t.service_item?.name ?? t.description}</span>
                <Pill tone={t.status} />
              </span>
              <span className="text-xs text-text-muted">{t.ticket_no}{t.location_detail ? ` · ${t.location_detail}` : ''} · {shortDateTime(t.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </SidePanel>
  );
}

const jobs = (n: number) => `${n} job${n === 1 ? '' : 's'}`;

function cards(data: HotspotsEnvelope | null): (StatCardProps & { id: string })[] {
  const c = data?.cards;
  return [
    { id: 'repeats', label: 'Facilities with repeats', value: c?.facilities_with_repeats ?? 0, detail: `of ${c?.facilities_with_jobs ?? 0} with any job`, icon: MapPin, tone: 'red' },
    { id: 'share', label: 'Repeat jobs', value: c?.repeat_pct == null ? '—' : `${c.repeat_pct}%`, warn: !!c?.repeat_pct, detail: 'same issue, same place, within 90 days', icon: Info, tone: 'amber' },
    { id: 'busiest', label: 'Busiest facility', value: c?.busiest ? jobs(c.busiest.jobs) : '—', detail: c?.busiest ? `${c.busiest.name}, ${c.busiest.campus}` : undefined, icon: Building, tone: 'blue' },
    {
      id: 'issue', label: 'Most frequent issue', value: c?.issue ? jobs(c.issue.jobs) : '—', icon: Wrench, tone: 'violet',
      detail: c?.issue ? `${c.issue.name}, at ${c.issue.facilities} facilit${c.issue.facilities === 1 ? 'y' : 'ies'}` : undefined,
    },
  ];
}
