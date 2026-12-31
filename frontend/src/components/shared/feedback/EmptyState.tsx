import type { ReactNode } from 'react';
import { Check, Inbox, Info, Search, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** `done`: nothing left to do. `no-match`: a filter or search hides everything. */
type Kind = 'empty' | 'done' | 'no-match' | 'error';

const KIND: Record<Kind, { icon: LucideIcon; tile: string }> = {
  empty:      { icon: Inbox,  tile: 'bg-chip-border text-text-muted' },
  done:       { icon: Check,  tile: 'bg-pill-resolved-bg text-tone-green' },
  'no-match': { icon: Search, tile: 'bg-chip-border text-text-muted' },
  error:      { icon: Info,   tile: 'bg-pill-overdue-bg text-tone-red' },
};

/** What a list shows when it has no rows: why, and the one thing to do about it. */
export function EmptyState({ kind, icon, title, body, action, className }: {
  kind: Kind;
  /** Replaces the kind's own icon. */
  icon?: LucideIcon;
  title: string;
  body: string;
  action?: ReactNode;
  className?: string;
}) {
  const Icon = icon ?? KIND[kind].icon;
  return (
    <div role={kind === 'error' ? 'alert' : undefined} className={cn('flex flex-col items-center gap-3 px-7 py-10 text-center', className)}>
      <span className={cn('inline-flex size-14 items-center justify-center rounded-2xl', KIND[kind].tile)}>
        <Icon className="size-6.5" aria-hidden />
      </span>
      <span className="text-base leading-natural font-bold text-text">{title}</span>
      <span className="max-w-75 text-ui leading-normal text-text-muted">{body}</span>
      {action}
    </div>
  );
}

/** Placeholder rows while a list loads, with what is loading said underneath. */
export function SkeletonRows({ label, className }: { label: string; className?: string }) {
  return (
    <div role="status" className={cn('flex flex-col gap-3.5 p-4.5', className)}>
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="flex animate-pulse items-center gap-3" aria-hidden>
          <span className="h-3 w-27.5 rounded-md bg-chip-border" />
          <span className="h-3 flex-1 rounded-md bg-chip-border" />
          <span className="h-5 w-17.5 rounded-full bg-chip-border" />
        </div>
      ))}
      <span className="text-center text-xs leading-natural text-text-muted">{label}</span>
    </div>
  );
}
