// The row of filter pills above a ticket table. It carries the choice; the
// table beside it carries the rows.

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { PILL, type PillTone } from '@/constants/tickets';
import type { FilterPill } from '@/types';

interface FilterPillsProps {
  pills: FilterPill[];
  active: string;
  onChange: (key: string) => void;
  loading?: boolean;
  className?: string;
}

/** The pill colours a filter wears; none for a plain pill. */
function toneFor(variant: FilterPill['variant']): PillTone | null {
  if (!variant) return null;
  return variant === 'danger' ? 'overdue' : variant;
}

export function FilterPills({ pills, active, onChange, loading = false, className }: FilterPillsProps) {
  if (loading) {
    return (
      <div className={cn('flex items-center gap-2 flex-wrap', className)}>
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-20 rounded-full" />
        ))}
      </div>
    );
  }

  return (
    <div className={cn('flex items-center gap-2 flex-wrap', className)}>
      {pills.map((pill) => {
        const isActive = active === pill.key;
        const tone = toneFor(pill.variant);

        return (
          <Button
            key={pill.key}
            variant={tone || isActive ? 'outline' : 'ghost'}
            size="sm"
            onClick={() => onChange(pill.key)}
            // A status pill is always tinted, so the row reads as a legend
            // before anything is picked; picking it adds a border in its colour.
            className={cn(
              'rounded-full gap-1.5 h-8 px-3 text-sm font-medium',
              tone && cn(PILL[tone].colours, 'border-transparent hover:opacity-90'),
              !tone && !isActive && 'text-muted-foreground hover:text-foreground',
              !tone && isActive && 'bg-pill-open-bg text-pill-open',
              isActive && 'font-semibold border-2 border-current',
            )}
          >
            {pill.label}
          </Button>
        );
      })}
    </div>
  );
}
