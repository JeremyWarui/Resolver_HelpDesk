import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { personColour } from '@/constants/colors';
import { initials } from '@/utils/identity';

/** A person's initials in a small round badge: a register row's lead, or the signed-in user's pill. */
export function Initials({ name, className }: { name: string; className: string }) {
  return (
    <div className={cn('flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold', className)}>
      {initials(name)}
    </div>
  );
}

/** A person's initials in their own colour, picked by `colourKey` so they keep it on every page. */
export function PersonInitials({ name, colourKey }: { name: string; colourKey: number | string }) {
  return <Initials name={name} className={cn('size-7.5 text-xs font-bold text-white', personColour(colourKey))} />;
}

/** A register row's person: their initials, the name in bold, and a muted line under it. */
export function PersonCell({ name, colourKey, sub }: { name: string; colourKey: number | string; sub: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <PersonInitials name={name} colourKey={colourKey} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-semibold">{name}</span>
        <span className="truncate text-xs text-text-muted">{sub}</span>
      </span>
    </span>
  );
}
