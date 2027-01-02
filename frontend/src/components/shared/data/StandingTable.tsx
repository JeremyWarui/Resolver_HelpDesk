import { FigureTable, Flagged, type FigureColumn } from '@/components/shared/data/FigureTable';
import { Legend } from '@/components/shared/data/TrendChart';
import type { StandingRow } from '@/types';
import { duration } from '@/utils/date';
import { belowTarget, formatRating, roundPct } from '@/utils/format';

/** Open work in three parts, as the bar stacks it. */
const PARTS = [
  ['Unassigned', 'bg-tone-blue', 'waiting'],
  ['With a technician', 'bg-tone-amber', 'with_technician'],
  ['On hold', 'bg-tone-violet', 'on_hold'],
] as const;

/** Campuses, sections, technicians or issues side by side over a period; `openWork` adds what each has open and overdue now. */
export function StandingTable({ label, noun, rows, target, openWork, raised = 'Raised' }: {
  label: string;
  /** The first column's heading. */
  noun: string;
  rows: StandingRow[];
  target: number;
  openWork?: boolean;
  /** What the jobs that came in are called. */
  raised?: string;
}) {
  const most = Math.max(1, ...rows.map((r) => r.open_now));
  const width = openWork
    ? ['sm:w-[16%]', 'sm:w-[18%]', 'sm:w-[11%]', 'sm:w-[10%]', 'sm:w-[12.5%]', 'sm:w-[11%]', 'sm:w-[14%]', 'sm:w-[8.5%]']
    : [undefined, undefined, undefined, undefined, undefined, undefined];
  const open: FigureColumn<StandingRow>[] = [
    { header: 'Open work', wide: true, cell: (r) => <OpenWork row={r} most={most} /> },
    { header: 'Overdue', cell: (r) => <Flagged bad={r.overdue > 0}>{r.overdue}</Flagged> },
  ];
  const columns: FigureColumn<StandingRow>[] = [
    { header: noun, cell: (r) => r.label },
    ...(openWork ? open : []),
    { header: raised, cell: (r) => r.total },
    { header: 'Resolved', cell: (r) => r.settled },
    { header: 'On time', cell: (r) => <Flagged bad={belowTarget(r.resolution_sla_pct, target, r.settled)}>{roundPct(r.resolution_sla_pct)}</Flagged> },
    { header: 'Time to fix', cell: (r) => <span className="whitespace-nowrap">{duration(r.resolution_seconds_avg)}</span> },
    { header: 'Rating', cell: (r) => formatRating(r.rating_avg) },
  ];
  return (
    <>
      <FigureTable label={label} columns={columns.map((c, i) => ({ ...c, width: width[i] }))} rows={rows} rowKey={(r) => r.key} />
      {openWork && <Legend keys={PARTS.map(([text, colour]) => [text, colour] as const)} className="border-t border-divider px-4 pt-2 pb-4" />}
    </>
  );
}

/** One row's open work as a bar, against the busiest row's. */
function OpenWork({ row, most }: { row: StandingRow; most: number }) {
  return (
    <span className="flex items-center gap-2">
      <span role="img" aria-label={PARTS.map(([text, , key]) => `${row[key]} ${text.toLowerCase()}`).join(', ')}
        className="flex h-2 w-[calc(100%-34px)] max-w-37.5 gap-0.5 overflow-hidden rounded-full bg-subtle max-sm:w-[calc(100%-42px)] max-sm:max-w-none">
        {PARTS.map(([text, colour, key]) => row[key] > 0 && <span key={text} className={colour} style={{ width: `${(row[key] / most) * 100}%` }} />)}
      </span>
      <b className="font-bold tabular-nums">{row.open_now}</b>
    </span>
  );
}
