import { cn } from '@/lib/utils';
import { initials } from '@/utils/identity';

/** A person's initials in a small round badge: a register row's lead, or the signed-in user's pill. */
export function Initials({ name, className }: { name: string; className?: string }) {
  return (
    <div className={cn('flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary', className)}>
      {initials(name)}
    </div>
  );
}
