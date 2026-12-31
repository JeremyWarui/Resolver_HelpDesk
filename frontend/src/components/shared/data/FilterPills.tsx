import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { chipClass } from '@/components/shared/data/chip';
import type { FilterPill } from '@/types';

/** A row of chips above a list: one chosen at a time, each with its count when known. A row that scrolls keeps the chosen one in sight. */
export function FilterPills({ pills, active, onChange, className }: {
  pills: FilterPill[];
  active: string;
  onChange: (key: string) => void;
  className?: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = row.current?.getBoundingClientRect();
    const chip = row.current?.querySelector('[aria-pressed="true"]')?.getBoundingClientRect();
    if (box && chip) row.current!.scrollLeft += chip.left + chip.width / 2 - (box.left + box.width / 2);
  }, [active, pills.length]);

  return (
    <div ref={row} role="group" aria-label="Show" className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {pills.map((pill) => {
        const on = pill.key === active;
        return (
          <button
            key={pill.key}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(pill.key)}
            className={chipClass(on, pill.warn)}
          >
            {pill.label}
            {pill.count != null && <span className="tabular-nums opacity-70">{pill.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
