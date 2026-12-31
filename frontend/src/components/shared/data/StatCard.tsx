import { Link } from 'react-router-dom';
import { Check, ChevronRight, Clock, Inbox, Star, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TONE, type Tone } from '@/constants/colors';
import { duration } from '@/utils/date';
import { formatPct, formatRating, plural, tooFew } from '@/utils/format';
import type { PeriodBefore, Totals } from '@/types';

interface StatCardProps {
  icon: LucideIcon;
  /** Red shows only while `alert` is on; otherwise the icon is grey. */
  tone: Tone;
  label: string;
  value: number | string;
  detail?: string;
  /** Paints the value red: a count that is bad news when it is not zero. */
  alert?: boolean;
  /** Paints the value amber: a count that wants attention, short of bad news. */
  warn?: boolean;
  loading?: boolean;
  /** Where the whole card leads: the list behind its count. */
  to?: string;
}

/** A card in a row, named by its id. */
export type StatCardItem = StatCardProps & { id: string };

/** One figure: an icon on its tint, a label, the value and a line of detail. */
export function StatCard({ icon: Icon, tone, label, value, detail, alert = false, warn = false, loading = false, to }: StatCardProps) {
  return (
    <div role="group" aria-label={label}
      className={cn('relative flex min-w-0 flex-col gap-2.5 rounded-lg border border-card-border bg-card px-4.5 py-4 shadow-card', to && 'hover:bg-row-group')}>
      <div className="flex items-center gap-2.5">
        <span className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-lg', TONE[tone === 'red' && !alert ? 'grey' : tone].tile)}>
          <Icon className="size-4" aria-hidden />
        </span>
        <span className="flex-1 text-ui leading-tight font-semibold text-text-label">
          {to ? <Link to={to} className="after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring">{label}</Link> : label}
        </span>
        {to && <ChevronRight className="size-3.5 shrink-0 text-text-quiet" aria-hidden />}
      </div>
      {loading ? (
        <div className="flex flex-col gap-1.5" aria-hidden>
          <span className="h-7 w-16 animate-pulse rounded-md bg-divider" />
          <span className="h-3 w-28 animate-pulse rounded-md bg-subtle" />
        </div>
      ) : (
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className={cn('truncate text-stat font-extrabold tabular-nums', alert ? 'text-tone-red' : warn ? 'text-amber-ink' : 'text-text')}>{value}</span>
          {detail && <span className="text-detail text-text-muted">{detail}</span>}
        </div>
      )}
    </div>
  );
}

/** A row of stat cards, one line on a wide screen whatever the count. */
export function StatCardRow({ cards, loading }: { cards: StatCardItem[]; loading: boolean }) {
  return (
    <div className={cn('grid gap-2.5', GRID[cards.length] ?? 'grid-cols-2 lg:grid-cols-4')}>
      {cards.map(({ id, ...card }) => <StatCard key={id} {...card} loading={loading} />)}
    </div>
  );
}

const GRID: Record<number, string> = {
  4: 'grid-cols-2 lg:grid-cols-4',
  5: 'grid-cols-2 lg:grid-cols-3 xl:grid-cols-5',
  6: 'grid-cols-2 lg:grid-cols-3 xl:grid-cols-6',
};

/**
 * The figures every report opens with, each against the period before: "86 the week before".
 * A page picks the ones it shows and adds its own.
 */
export function periodFigures(now: Partial<Totals> | undefined, before: Partial<PeriodBefore> | undefined, when: string): Record<'raised' | 'resolved' | 'onTime' | 'time' | 'rating', StatCardItem> {
  return {
    raised: { id: 'raised', label: 'Raised', value: now?.total ?? 0, detail: `${before?.total ?? 0} ${when}`, icon: Inbox, tone: 'blue' },
    resolved: { id: 'resolved', label: 'Resolved', value: now?.settled ?? 0, detail: `${before?.settled ?? 0} ${when}`, icon: Check, tone: 'green' },
    onTime: { id: 'on-time', label: 'On time', value: formatPct(now?.resolution_sla_pct), detail: tooFew(now?.settled, 'job') ?? `${formatPct(before?.resolution_sla_pct)} ${when}`, icon: Check, tone: 'green' },
    time: {
      id: 'time', label: 'Time to resolve', value: duration(now?.resolution_seconds_avg), icon: Clock, tone: 'violet',
      detail: `${duration(before?.resolution_seconds_avg)} ${when}`,
    },
    rating: { id: 'rating', label: 'Rating', value: formatRating(now?.rating_avg), detail: tooFew(now?.rating_count, 'rating') ?? plural(now?.rating_count ?? 0, 'rating'), icon: Star, tone: 'gold' },
  };
}
