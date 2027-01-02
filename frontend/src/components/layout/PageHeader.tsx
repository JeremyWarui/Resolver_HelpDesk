import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** The white band that opens a page: its title, a line under it and its button. A page's own `PageTabs` carry the band on below. */
export function PageHeader({ title, subtitle, actions, back }: { title: string; subtitle?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <header className="flex items-center gap-3 border-b border-card-border bg-card px-5 pt-7 pb-4 max-sm:flex-wrap max-sm:px-4 max-sm:pt-4.5 max-sm:pb-3 [&:has(+[data-page-tabs])]:border-b-0 [&:has(+[data-page-tabs])]:pb-0">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">{back}<h1 className="text-title font-bold text-text max-sm:text-brand">{title}</h1></div>
        {subtitle && <p className="mt-0.5 text-lead leading-normal text-text-muted">{subtitle}</p>}
      </div>
      {actions}
    </header>
  );
}

/** A page's tabs, in the band under its title, with what sits beside them. A phone puts a search on a line of its own. */
export function PageTabs({ children, beside }: { children: ReactNode; beside?: ReactNode }) {
  return (
    <div data-page-tabs className="flex items-center gap-3 border-b border-card-border bg-card px-5 pt-3 pb-2.5 max-sm:flex-wrap max-sm:px-4">
      {children}
      {beside}
    </div>
  );
}

/** What follows the band: a column of cards on the grey ground. */
export function PageBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('flex flex-col gap-3.5 px-4 pt-4 pb-7 max-sm:gap-3 max-sm:px-3 max-sm:pt-3', className)}>{children}</div>;
}
