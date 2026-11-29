import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** A titled card: a chart, a table of figures or a list, with an icon before its title and a control or note on its right, where given. */
export function Panel({ title, lead, right, children, className }: {
  title: string;
  lead?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-label={title} className={cn('flex flex-col overflow-hidden rounded-lg border border-card-border bg-card shadow-card', className)}>
      <div className="flex items-center gap-2.5 px-4 py-3.5">
        {lead}
        <h2 className="flex-1 text-sm leading-natural font-bold">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}
