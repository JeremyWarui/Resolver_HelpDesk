import { cn } from '@/lib/utils';
import type { FilterPill } from '@/types';

/** A row of chips above a list: one chosen at a time, each with its count when known. */
export function FilterPills({ pills, active, onChange, className }: {
  pills: FilterPill[];
  active: string;
  onChange: (key: string) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label="Show" className={cn('flex flex-wrap items-center gap-2', className)}>
      {pills.map((pill) => {
        const on = pill.key === active;
        return (
          <button
            key={pill.key}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(pill.key)}
            className={cn(
              'inline-flex h-7.5 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-ui font-semibold transition-colors',
              on ? 'border-dark bg-dark text-white'
                : pill.warn ? 'border-chip-warn-border bg-chip-warn-bg text-pill-medium hover:bg-pill-medium-bg'
                  : 'border-chip-border bg-page text-text-body hover:bg-subtle',
            )}
          >
            {pill.label}
            {pill.count != null && <span className="tabular-nums opacity-70">{pill.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
