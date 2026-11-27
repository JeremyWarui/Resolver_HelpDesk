import type { ReactNode } from 'react';

/** A page's title, with a line under it saying what the page covers. On a phone the top bar carries the title instead. */
export function PageHeader({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  return (
    <header className="flex shrink-0 flex-col gap-1 border-b border-divider px-5 pb-3.5 pt-4.5 max-sm:sr-only">
      <h1 className="text-title font-bold text-text">{title}</h1>
      {subtitle && <p className="text-ui text-text-label">{subtitle}</p>}
    </header>
  );
}
