import type { ReactNode } from 'react';

/** A page's title, with a line under it saying what the page covers, and the page's own controls on the right. On a phone the top bar carries the title instead. */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex shrink-0 items-end gap-3 border-b border-divider px-5 pb-3.5 pt-4.5 max-sm:sr-only">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h1 className="text-title font-bold text-text">{title}</h1>
        {subtitle && <p className="text-ui text-text-label">{subtitle}</p>}
      </div>
      {actions}
    </header>
  );
}
