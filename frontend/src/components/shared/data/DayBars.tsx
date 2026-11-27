import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export interface DayBar {
  /** Its label under the pair: "Nov 19", "Week 2". */
  label: string;
  raised: number;
  resolved: number;
}

/** The chart's height, without its labels. */
const HEIGHT = 'h-50';

/** Raised beside resolved, a pair of bars per day or week, over five grid lines. */
export function DayBars({ bars, loading }: { bars: DayBar[] | null; loading?: boolean }) {
  if (loading || !bars) return <Skeleton className={cn('mx-4 mb-4', HEIGHT)} />;
  const most = Math.max(1, ...bars.flatMap((b) => [b.raised, b.resolved]));
  return (
    <div className="flex flex-col gap-2.5 px-4 pb-3.5">
      <div role="img" aria-label={bars.map((b) => `${b.label}: ${b.raised} raised, ${b.resolved} resolved`).join('; ')}>
        <div className={cn('relative', HEIGHT)}>
          <div className="absolute inset-0 flex flex-col justify-between" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => <span key={i} className="h-px bg-divider" />)}
          </div>
          <div className="relative flex h-full items-end">
            {bars.map((b) => (
              <div key={b.label} className="flex h-full flex-1 items-end justify-center gap-1">
                <span className="w-2.5 rounded-t-xs bg-action" style={{ height: `${(b.raised / most) * 100}%` }} />
                <span className="w-2.5 rounded-t-xs bg-tone-green" style={{ height: `${(b.resolved / most) * 100}%` }} />
              </div>
            ))}
          </div>
        </div>
        <div className="mt-2 flex" aria-hidden>
          {bars.map((b) => <span key={b.label} className="flex-1 text-center text-ui text-text-muted">{b.label}</span>)}
        </div>
      </div>
      <div className="flex gap-3.5 text-xs text-text-muted">
        <Key className="bg-action">Raised</Key>
        <Key className="bg-tone-green">Resolved</Key>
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
