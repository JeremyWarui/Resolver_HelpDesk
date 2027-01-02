import { cn } from '@/lib/utils';

/** How far a job card has got, as a bar. */
export const CardProgress = ({ done, of, className }: { done: number; of: number; className?: string }) => (
  <span className={cn('block h-2 shrink-0 overflow-hidden rounded-full bg-subtle', className)} aria-hidden>
    <span className="block h-full rounded-full bg-tone-green" style={{ width: `${of ? (done / of) * 100 : 0}%` }} />
  </span>
);
