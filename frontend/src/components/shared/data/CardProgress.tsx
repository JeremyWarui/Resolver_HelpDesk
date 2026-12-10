import { cn } from '@/lib/utils';

/** How far a job card has got: green for the share done, amber for the share being worked when `working` is given. */
export function CardProgress({ done, of, working, className }: { done: number; of: number; working?: number; className?: string }) {
  const share = (n: number) => `${of ? (n / of) * 100 : 0}%`;
  return (
    <span className={cn('flex h-1 overflow-hidden rounded-full bg-chip-border', className)} aria-hidden>
      <span className="bg-tone-green" style={{ width: share(done) }} />
      {working != null && <span className="bg-tone-amber" style={{ width: share(working) }} />}
    </span>
  );
}
