import { cn } from '@/lib/utils';

/** How far a job card has got, as a thin bar, green for the share done. */
export function CardProgress({ done, jobs, className }: { done: number; jobs: number; className?: string }) {
  return (
    <span className={cn('h-1 overflow-hidden rounded-full bg-chip-border', className)} aria-hidden>
      <span className="block h-full bg-tone-green" style={{ width: `${(done / jobs) * 100}%` }} />
    </span>
  );
}
