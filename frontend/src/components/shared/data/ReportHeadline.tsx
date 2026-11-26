import { CheckCheck, CheckCircle2, ClipboardList, Hourglass, PauseCircle, Star } from 'lucide-react';
import { StatCardRow } from '@/components/shared/data/StatCard';
import type { Bottleneck, PeriodBefore, Totals } from '@/types';
import { formatSeconds } from '@/utils/date';
import { formatPct as pct } from '@/utils/format';

/** A Reports page's six headline cards, each beside the period before where that means something. */
export default function ReportHeadline({ current, previous, holds, loading }: {
  current: Totals | undefined;
  previous: PeriodBefore | undefined;
  /** What is on hold now, by reason: the card is their sum, so it agrees with the On Hold panel. */
  holds: Bottleneck[] | undefined;
  loading: boolean;
}) {
  const c = current;
  const p = previous;
  return (
    <StatCardRow
      loading={loading}
      cards={[
        {
          id: 'raised', label: 'Raised', value: c?.total ?? 0,
          detail: p ? `${p.total} the period before` : 'Tickets raised in the period',
          icon: ClipboardList, tone: 'blue',
        },
        {
          id: 'resolved', label: 'Resolved', value: c?.settled ?? 0,
          detail: p ? `${p.settled} the period before` : 'Of the tickets raised in the period',
          icon: CheckCheck, tone: 'green',
        },
        {
          id: 'on-hold', label: 'On hold now', value: (holds ?? []).reduce((sum, row) => sum + row.total, 0),
          detail: 'Paused right now',
          icon: PauseCircle, tone: 'violet',
        },
        {
          id: 'on-time', label: 'Resolved on time', value: pct(c?.resolution_sla_pct ?? null),
          detail: p?.resolution_sla_pct != null ? `${p.resolution_sla_pct}% the period before` : 'Settled work, by its deadline',
          icon: CheckCircle2, tone: 'green',
        },
        {
          id: 'resolve', label: 'Time to resolve', value: formatSeconds(c?.resolution_seconds_avg ?? null),
          detail: p?.resolution_seconds_avg != null ? `${formatSeconds(p.resolution_seconds_avg)} the period before` : 'Holds left out',
          icon: Hourglass, tone: 'violet',
        },
        {
          id: 'rating', label: 'Rating', value: c?.rating_avg == null ? '—' : `${c.rating_avg} / 5`,
          detail: `${c?.rating_count ?? 0} ratings`,
          icon: Star, tone: 'gold',
        },
      ]}
    />
  );
}
