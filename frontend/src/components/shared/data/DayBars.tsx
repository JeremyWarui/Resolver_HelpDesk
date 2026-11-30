import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export interface DayBar {
  /** Its label under the pair: "Nov 19", "Week 2". */
  label: string;
  raised: number;
  resolved: number;
  /** Stacked above `resolved`: the part that finished past target. */
  late?: number;
  /** Above the second bar of the pair: "78%". */
  note?: string;
}

/** The chart's height without its labels, and the labels' size: the dashboard's tall, Service quality's months medium, a report beside other panels short. */
const SIZE = {
  tall: { height: 'h-50', label: 'text-ui' },
  medium: { height: 'h-32.5', label: 'text-xs' },
  short: { height: 'h-26', label: 'text-micro' },
} as const;

/**
 * Raised beside resolved, a pair of bars per day, week or month, over five grid
 * lines. `raised` and `resolved` name the pair where they count something else,
 * such as jobs assigned; `late` names the part stacked above resolved, and
 * `caption` follows the key.
 */
export function DayBars({ bars, loading, size = 'tall', raised = 'Raised', resolved = 'Resolved', late, caption }: {
  bars: DayBar[] | null; loading?: boolean; size?: keyof typeof SIZE; raised?: string; resolved?: string; late?: string; caption?: string;
}) {
  const { height, label } = SIZE[size];
  if (loading || !bars) return <Skeleton className={cn('mx-4 mb-4', height)} />;
  const most = Math.max(1, ...bars.flatMap((b) => [b.raised, b.resolved + (b.late ?? 0)]));
  const said = (b: DayBar) => `${b.label}: ${b.raised} ${raised.toLowerCase()}, ${b.resolved} ${resolved.toLowerCase()}`
    + (late ? `, ${b.late ?? 0} ${late.toLowerCase()}` : '') + (b.note ? ` (${b.note})` : '');
  return (
    <div className="flex flex-col gap-2.5 px-4 pb-3.5">
      <div role="img" aria-label={bars.map(said).join('; ')}>
        <div className={cn('relative', height)}>
          <div className="absolute inset-0 flex flex-col justify-between" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => <span key={i} className="h-px bg-divider" />)}
          </div>
          <div className="relative flex h-full items-end">
            {bars.map((b, i) => (
              <div key={i} className="flex h-full flex-1 items-end justify-center gap-1">
                <span className="w-2.5 rounded-t-xs bg-action" style={{ height: `${(b.raised / most) * 100}%` }} />
                {/* The stack is as tall as its parts, and the note sits above it, outside that height. */}
                <span className="relative flex w-2.5 flex-col" style={{ height: `${((b.resolved + (b.late ?? 0)) / most) * 100}%` }}>
                  {b.note && <span className="absolute bottom-full left-1/2 mb-0.5 -translate-x-1/2 text-micro font-bold whitespace-nowrap text-green-ink">{b.note}</span>}
                  {late && <span className="w-full shrink-0 rounded-t-xs bg-chart-late" style={{ flexGrow: b.late ?? 0 }} />}
                  <span className={cn('w-full shrink-0 bg-tone-green', !(late && b.late) && 'rounded-t-xs')} style={{ flexGrow: b.resolved }} />
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-2 flex" aria-hidden>
          {bars.map((b, i) => <span key={i} className={cn('flex-1 text-center text-text-muted', label)}>{b.label}</span>)}
        </div>
      </div>
      <div className="flex gap-3.5 text-xs text-text-muted">
        <Key className="bg-action">{raised}</Key>
        <Key className="bg-tone-green">{resolved}</Key>
        {late && <Key className="bg-chart-late">{late}</Key>}
        {caption && <span>{caption}</span>}
      </div>
    </div>
  );
}

/** A colour key: a swatch and what it stands for. */
export function Key({ className, children }: { className: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn('size-2.5 rounded-[3px]', className)} aria-hidden />
      {children}
    </span>
  );
}
