import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TONE } from '@/constants/colors';
import { FIGURE_LOOK, type FigureLabel } from '@/constants/figures';

export interface Figure {
  label: FigureLabel;
  value: number | string;
  /** What the number covers: "right now", "60 the week before". */
  small?: string;
  /** Bad news: the number and its icon turn red. */
  alert?: boolean;
  /** Where the figure leads: the list behind it. */
  to?: string;
}

/** Columns by how many figures there are; six go three to a row on a narrow page. */
const GRID: Record<number, string> = {
  3: 'sm:grid-cols-3',
  4: 'sm:grid-cols-4',
  5: 'sm:grid-cols-5',
  6: 'sm:grid-cols-6 sm:@max-[980px]/page:grid-cols-3',
};

const CELL = 'min-w-0 border-card-border px-4 pt-3.75 pb-3.5 max-sm:px-3.5 max-sm:py-3.25 '
  + '-mt-px -ml-px border-t border-l max-sm:last:odd:col-span-full';

/** A page's figures in one card, side by side; two to a row on a phone. Dashes until they load. */
export function Figures({ figures }: { figures: Figure[] }) {
  const tight = figures.length > 5;
  return (
    <section aria-label="Figures" className={cn('grid grid-cols-2 overflow-hidden rounded-lg border border-card-border bg-card', GRID[figures.length])}>
      {figures.map(({ label, value, small, alert, to }) => {
        const [Icon, tone] = FIGURE_LOOK[label];
        const inside = (
          <>
            <span className={cn('mb-2 flex min-h-8 items-center gap-2.5 text-sm leading-tight font-semibold text-text-label max-sm:min-h-8.5 max-sm:text-cell',
              tight && 'sm:@max-[1130px]/page:gap-2 sm:@max-[1130px]/page:text-cell')}>
              <span className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-md max-sm:size-7', TONE[tone === 'red' && !alert ? 'grey' : tone].tile,
                tight && '@max-[1130px]/page:size-7')}>
                <Icon className="size-4.25" aria-hidden />
              </span>
              <span className="flex-1">{label}</span>
              {to && <ChevronRight className="size-3.75 shrink-0 text-text-muted" aria-hidden />}
            </span>
            <b className={cn('block truncate text-stat font-extrabold tabular-nums max-sm:text-2xl', alert && 'text-pill-critical')}>{value}</b>
            {figures.some((f) => f.small) && <span className="mt-0.5 block text-ui text-text-muted">{small || '\u00a0'}</span>}
          </>
        );
        return to
          ? <Link key={label} to={to} role="group" aria-label={label} className={cn(CELL, 'hover:bg-row-group focus-visible:outline-2 focus-visible:-outline-offset-3 focus-visible:outline-ring')}>{inside}</Link>
          : <div key={label} role="group" aria-label={label} className={CELL}>{inside}</div>;
      })}
    </section>
  );
}
