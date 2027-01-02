import { useState } from 'react';
import { cn } from '@/lib/utils';
import { bucketLabel, formatDate } from '@/utils/date';
import type { Bucket, TrendRow } from '@/types';

const HEIGHT = {
  short: 'h-44.5',
  tall: 'h-44.5 sm:h-70',
  /** As tall as its card, which stands as tall as its neighbour. */
  fill: 'h-44.5 @min-[981px]/page:h-auto @min-[981px]/page:min-h-50 @min-[981px]/page:flex-1',
} as const;

/** The lines' step: the smallest of these that four of reach the tallest bar. */
const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500];

/** Raised beside resolved, a pair of bars per day, week or month, with the pair pointed at read out. */
export function TrendChart({ rows, bucket, height = 'short', raised = 'Raised' }: {
  rows: TrendRow[];
  bucket: Bucket;
  height?: keyof typeof HEIGHT;
  /** What the blue bars count. */
  raised?: string;
}) {
  const [on, setOn] = useState<number | null>(null);
  const most = Math.max(1, ...rows.flatMap((r) => [r.raised, r.resolved]));
  const top = 4 * (STEPS.find((s) => s * 4 >= most) ?? Math.ceil(most / 4));
  // Every bar named, or as many as fit side by side.
  const every = rows.length > 20 ? 3 : bucket === 'week' && rows.length > 8 ? 2 : 1;
  const shown = on == null ? null : rows[on];
  const words = (r: TrendRow) => `${bucket === 'week' ? 'Week of ' : ''}${bucketLabel(r.start, bucket)}`;

  return (
    <div className={cn('flex flex-col px-4 pt-2 pb-4', height === 'fill' && 'flex-1')}>
      <div className={cn('relative ml-6.5 border-b border-control-border', HEIGHT[height])}>
        {[0, 25, 50, 75, 100].map((at) => (
          <div key={at} aria-hidden>
            {at > 0 && <span className="absolute inset-x-0 h-px bg-divider" style={{ bottom: `${at}%` }} />}
            <span className="absolute right-full mr-2 translate-y-1/2 text-xs tabular-nums text-text-muted" style={{ bottom: `${at}%` }}>{(top * at) / 100}</span>
          </div>
        ))}
        <div className="absolute inset-0 flex" onMouseLeave={() => setOn(null)}>
          {rows.map((r, i) => (
            <button key={r.start} type="button" aria-label={`${words(r)}: ${r.raised} ${raised.toLowerCase()}, ${r.resolved} resolved`}
              onMouseEnter={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)}
              className="flex h-full flex-1 cursor-default items-end justify-center gap-0.5 rounded-t-xs outline-none hover:bg-chart-hover focus-visible:bg-chart-hover">
              <span className="min-h-px w-[38%] max-w-2.75 rounded-t-[3px] bg-tone-blue" style={{ height: `${(r.raised / top) * 100}%` }} />
              <span className="min-h-px w-[38%] max-w-2.75 rounded-t-[3px] bg-tone-green" style={{ height: `${(r.resolved / top) * 100}%` }} />
            </button>
          ))}
        </div>
        {shown && (
          <div aria-hidden className={cn('pointer-events-none absolute top-0 z-10 rounded-md border border-card-border bg-card px-2.75 py-2 text-ui leading-relaxed whitespace-nowrap shadow-tip',
            on! < rows.length / 2 ? 'translate-x-3' : '-translate-x-[calc(100%+12px)]')} style={{ left: `${((on! + 0.5) / rows.length) * 100}%` }}>
            <b className="block font-semibold">{words(shown)}</b>
            <Key className="bg-tone-blue">{`${shown.raised} ${raised.toLowerCase()}`}</Key><br />
            <Key className="bg-tone-green">{`${shown.resolved} resolved`}</Key>
          </div>
        )}
      </div>
      <div className="mt-1.5 ml-6.5 flex" aria-hidden>
        {rows.map((r, i) => (
          <span key={r.start} className={cn('flex-1 text-center text-xs whitespace-nowrap text-text-muted', rows.length > 7 && every === 1 && 'max-sm:even:invisible')}>
            {i % every === 0 ? label(r.start, bucket, i) : ''}
          </span>
        ))}
      </div>
      <Legend keys={[[raised, 'bg-tone-blue'], ['Resolved', 'bg-tone-green']]} className="mt-3" />
    </div>
  );
}

/** A day is its number, with the month on the first bar and the first of a month; a week, the day it starts. */
function label(start: string, bucket: Bucket, i: number): string {
  if (bucket !== 'day') return bucketLabel(start, bucket);
  const day = new Date(start).getDate();
  return i === 0 || day === 1 ? formatDate(start).split(' ').slice(0, 2).join(' ') : String(day);
}

/** What each colour stands for. */
export function Legend({ keys, className }: { keys: readonly (readonly [string, string])[]; className?: string }) {
  return <div className={cn('flex flex-wrap gap-x-4 gap-y-1 text-detail text-text-body', className)}>{keys.map(([text, colour]) => <Key key={text} className={colour}>{text}</Key>)}</div>;
}

const Key = ({ className, children }: { className: string; children: string }) => (
  <span className="inline-flex items-center gap-1.5"><span className={cn('size-2.5 rounded-[3px]', className)} aria-hidden />{children}</span>
);
