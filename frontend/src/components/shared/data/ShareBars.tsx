import { cn } from '@/lib/utils';

/** A few counts as bars with their numbers, each against the largest or, where they are parts of one, against the `whole`. */
export function ShareBars({ bars, whole, colour = 'bg-action', narrow }: {
  bars: { label: string; value: number }[];
  whole?: number;
  /** The bars' background class. */
  colour?: string;
  /** Short labels, such as "5 stars", leave the bars more room. */
  narrow?: boolean;
}) {
  const full = Math.max(1, whole ?? 0, ...bars.map((b) => b.value));
  return (
    <dl>
      {bars.map((b) => (
        <div key={b.label} className={cn('grid min-h-8 items-center gap-3 text-sm', narrow ? 'grid-cols-[56px_minmax(0,1fr)_24px]' : 'grid-cols-[170px_minmax(0,1fr)_24px] max-sm:grid-cols-[130px_minmax(0,1fr)_24px]')}>
          <dt className="truncate">{b.label}</dt>
          <dd className="contents">
            <span className="h-2 overflow-hidden rounded-full bg-subtle" aria-hidden><span className={cn('block h-full rounded-full', colour)} style={{ width: `${(b.value / full) * 100}%` }} /></span>
            <b className="tabular-nums">{b.value}</b>
          </dd>
        </div>
      ))}
    </dl>
  );
}
