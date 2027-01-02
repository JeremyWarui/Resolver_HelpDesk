import { Fragment, type CSSProperties } from 'react';
import { cn } from '@/lib/utils';

export interface HeatCell {
  text: string;
  small?: string;
  /** What a screen reader hears after the row and the column. */
  says: string;
  /** Background and border classes. */
  look?: string;
  /** How strong a blue, from 0 to 1, for a count against the largest one. */
  share?: number;
}

/** Two lists against each other, a coloured cell where they meet, and each row's total at its end. */
export function HeatGrid({ label, rows, columns, cell, all }: {
  label: string;
  rows: string[];
  columns: string[];
  cell: (row: number, column: number) => HeatCell;
  all: (row: number) => string;
}) {
  return (
    <div className="overflow-x-auto">
      <div role="group" aria-label={label} style={{ '--c': columns.length } as CSSProperties}
        className="grid min-w-150 grid-cols-[96px_repeat(var(--c),minmax(0,1fr))_64px] items-center gap-1 px-4 pb-4 max-sm:min-w-0 max-sm:grid-cols-[70px_repeat(var(--c),minmax(0,1fr))] max-sm:gap-0.75 max-sm:px-2.5 max-sm:pb-3.5">
        <span className="sticky left-0 bg-card" />
        {columns.map((c) => <span key={c} className="pb-1.5 text-center text-ui leading-tight font-semibold text-text-label max-sm:text-micro">{c}</span>)}
        <span className="pb-1.5 text-center text-ui leading-tight font-semibold text-text-label max-sm:hidden">All</span>
        {rows.map((r, i) => (
          <Fragment key={r}>
            <span className="sticky left-0 z-1 flex h-full items-center bg-card text-sm font-semibold max-sm:text-detail">{r}</span>
            {columns.map((c, j) => {
              const { text, small, says, look, share } = cell(i, j);
              const blue = share == null ? undefined : 0.06 + 0.74 * share;
              return (
                <div key={c} role="img" aria-label={`${r}, ${c}: ${says}`} style={share ? { background: `color-mix(in srgb, var(--tone-blue) ${Math.round(blue! * 100)}%, transparent)` } : undefined}
                  className={cn('flex h-13 flex-col items-center justify-center rounded-sm text-base leading-tight font-bold tabular-nums max-sm:h-11.5 max-sm:text-lead', share === 0 && 'bg-sheet', blue && blue > 0.56 && 'text-white', look)}>
                  {text}{small && <small className="text-detail font-normal text-text-body max-sm:hidden">{small}</small>}
                </div>
              );
            })}
            <span className="text-center font-bold tabular-nums max-sm:hidden">{all(i)}</span>
          </Fragment>
        ))}
      </div>
    </div>
  );
}
