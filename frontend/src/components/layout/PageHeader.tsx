import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** A page's title, a line under it, and its controls on the right. On a phone the top bar shows the title. */
export function PageHeader({ title, subtitle, actions, back }: { title: string; subtitle?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <header className={cn('flex shrink-0 items-end gap-3 border-b border-card-border px-5 pb-3.5 pt-4.5',
      actions ? 'max-sm:justify-end max-sm:px-4 max-sm:pb-3 max-sm:pt-3' : 'max-sm:sr-only')}>
      <div className="flex min-w-0 flex-1 flex-col gap-1 max-sm:sr-only">
        <div className="flex items-center gap-1">{back && <span className="contents max-sm:hidden">{back}</span>}<h1 className="text-title font-bold text-text">{title}</h1></div>
        {subtitle && <p className="text-ui text-text-label">{subtitle}</p>}
      </div>
      {actions}
    </header>
  );
}
