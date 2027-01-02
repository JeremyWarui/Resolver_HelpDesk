import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/** A titled card, with a note or a control at its right. */
export function Panel({ title, right, children, className }: { title: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn('flex min-w-0 flex-col overflow-hidden rounded-lg border border-card-border bg-card', className)}>
      <div className="flex min-h-16 shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 p-4 max-sm:min-h-14 max-sm:py-3.5">
        <h2 className="flex-1 text-lg leading-[1.3] font-bold whitespace-nowrap max-sm:text-value">{title}</h2>
        {typeof right === 'string' ? <span className="text-ui text-text-muted">{right}</span> : right}
      </div>
      {children}
    </section>
  );
}

const ROW = 'flex min-h-13 w-full items-center gap-3 border-t border-divider px-4 py-1.75 text-left first:border-t-0 [h2~&]:border-t [div+&]:border-t';

/** One line in a card or a panel: what it is, a muted word under it, and what sits at its right. `to` or `onClick` makes the whole line a way in. */
export function PanelRow({ title, sub, right, wrap, to, onClick }: {
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  /** The title may take more than one line. */
  wrap?: boolean;
  to?: string;
  onClick?: () => void;
}) {
  const inside = (
    <>
      <span className="min-w-0 flex-1">
        <b className={cn('block text-lead leading-snug font-semibold', wrap ? 'wrap-anywhere' : 'truncate max-sm:whitespace-normal')}>{title}</b>
        {sub && <span className="block truncate text-sm text-text-muted max-sm:whitespace-normal">{sub}</span>}
      </span>
      {typeof right === 'string' ? <span className="shrink-0 text-ui text-text-muted">{right}</span> : right}
      {to && !right && <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden />}
    </>
  );
  const press = `${ROW} hover:bg-row-group focus-visible:outline-2 focus-visible:-outline-offset-3 focus-visible:outline-ring`;
  if (to) return <Link to={to} className={press}>{inside}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className={press}>{inside}</button>;
  return <div className={ROW}>{inside}</div>;
}

/** What a card says when it has nothing to list. */
export const PanelEmpty = ({ children }: { children: ReactNode }) => (
  <p className="border-t border-divider px-4 py-5.5 text-center text-sm text-text-muted first:border-t-0">{children}</p>
);
