import { Skeleton } from '@/components/ui/skeleton';
import { Key } from '@/components/shared/data/DayBars';
import type { DashboardEnvelope } from '@/types';

/** The three stages of live work, in the order a job moves through them, in the colours of their cards on Tickets. */
const STAGES = [
  { key: 'waiting', label: 'Unassigned', fill: 'bg-tone-blue' },
  { key: 'with_technician', label: 'With a technician', fill: 'bg-tone-amber' },
  { key: 'on_hold', label: 'On hold', fill: 'bg-tone-violet' },
] as const;

type OpenWorkRow = DashboardEnvelope['open_work'][number];

/** Live work as one stacked bar per row, split by stage, each against the busiest row. */
export function OpenWorkBars({ rows }: { rows: OpenWorkRow[] | null }) {
  if (!rows) return <Skeleton className="mx-4 mb-4 h-40" />;
  const most = Math.max(1, ...rows.map((r) => r.open_now));
  return (
    <div className="flex flex-1 flex-col pb-3.5">
      <ul className="flex flex-1 flex-col justify-evenly">
        {rows.map((row) => (
          <li key={row.key} className="grid grid-cols-[80px_minmax(0,1fr)_28px] items-center gap-2.5 px-4 py-1.75 text-ui">
            <span className="truncate">{row.label}</span>
            <span className="flex h-2.5 overflow-hidden rounded-full bg-subtle" role="img"
              aria-label={`${row.label}: ${row.waiting} unassigned, ${row.with_technician} with a technician, ${row.on_hold} on hold`}>
              {STAGES.map((s) => row[s.key] > 0 && (
                <span key={s.key} className={s.fill} style={{ width: `${(row[s.key] / most) * 100}%` }} />
              ))}
            </span>
            <span className="text-right font-semibold tabular-nums">{row.open_now}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-3.5 px-4 pt-1 text-xs text-text-muted">
        {STAGES.map((s) => <Key key={s.key} className={s.fill}>{s.label}</Key>)}
      </div>
    </div>
  );
}
