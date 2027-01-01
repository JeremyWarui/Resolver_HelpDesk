import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** A page's title, a line under it, and its controls on the right. On a phone the top bar shows the title. */
export function PageHeader({ title, subtitle, actions, back }: { title: string; subtitle?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <header className={cn('flex shrink-0 items-center gap-3 border-b border-card-border bg-card px-5 pb-4 pt-7',
      // A page that opens with a row of tabs shares one white band with them.
      '[&:has(+main_[data-page-tabs])]:border-b-0 [&:has(+main_[data-page-tabs])]:pb-2',
      actions ? 'max-sm:justify-end max-sm:px-4 max-sm:pb-3 max-sm:pt-3' : 'max-sm:sr-only')}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 max-sm:sr-only">
        <div className="flex items-center gap-1">{back && <span className="contents max-sm:hidden">{back}</span>}<h1 className="text-title font-bold text-text">{title}</h1></div>
        {subtitle && <p className="text-lead text-text-muted">{subtitle}</p>}
      </div>
      {actions}
    </header>
  );
}
