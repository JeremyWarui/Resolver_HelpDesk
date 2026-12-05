// The Issue cell (S5d): type to search the problem and its item together, the
// problems most reported at the facility first, only those shown at its type.
// A match from another kind of work carries its trade; picking it moves the row.

import { forwardRef, useState } from 'react';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { marked } from '@/components/shared/request/match';
import { SearchPicker } from '@/components/shared/request/SearchPicker';
import type { FacilityTypeValue } from '@/constants/catalogue';
import type { CatalogItem } from '@/lib/api/catalogue';

/** A problem the sheet can offer, with the kind of work it routes to. */
export type Problem = CatalogItem & { tradeId: number; tradeName: string; tradeCode: string };

const shownAt = (p: Problem, type: FacilityTypeValue | null) => !type || !p.shown_in || p.shown_in.includes(type);
const matches = (p: Problem, q: string) => q.split(/\s+/).every((w) => `${p.name} ${p.item ?? ''}`.toLowerCase().includes(w));

export const IssuePicker = forwardRef<HTMLButtonElement, {
  /** Every active problem, of every kind of work. */
  problems: Problem[];
  /** The kind of work the row is in. */
  tradeId: number;
  facilityName: string | null;
  facilityType: FacilityTypeValue | null;
  /** Jobs raised at the facility on each problem, by its id. */
  counts: Record<string, number> | undefined;
  value: number | null;
  label: string;
  invalid?: boolean;
  /** `next` when Enter picked it: the sheet opens the next row. */
  onPick: (problem: Problem, next: boolean) => void;
}>(function IssuePicker({ problems, tradeId, facilityName, facilityType, counts, value, label, invalid, onPick }, ref) {
  const [byItem, setByItem] = useState(false);
  const chosen = problems.find((p) => p.id === value);
  const here = (p: Problem) => counts?.[String(p.id)] ?? 0;

  const groups = (query: string) => {
    const offered = problems.filter((p) => shownAt(p, facilityType));
    if (byItem && !query) {
      const ours = offered.filter((p) => p.tradeId === tradeId);
      const items = [...new Set(ours.map((p) => p.item ?? 'Other issues'))].sort();
      return items.map((item) => ({ heading: item, items: ours.filter((p) => (p.item ?? 'Other issues') === item) }));
    }
    const hits = offered.filter((p) => (query ? matches(p, query) : p.tradeId === tradeId));
    const reported = hits.filter((p) => here(p) > 0 && p.tradeId === tradeId).sort((a, b) => here(b) - here(a) || a.name.localeCompare(b.name));
    const rest = hits.filter((p) => !reported.includes(p))
      .sort((a, b) => Number(b.tradeId === tradeId) - Number(a.tradeId === tradeId) || a.name.localeCompare(b.name));
    return [
      { heading: facilityName ? `Most reported at ${facilityName}` : 'Most reported here', items: reported },
      { heading: query ? 'Other matches' : 'Every problem', items: rest },
    ];
  };

  return (
    <SearchPicker
      label={label} idPrefix={`problem-${label.replace(/\s+/g, '-')}`} listLabel="Problems" placeholder="Search problems" prompt="Choose an issue"
      chosen={chosen ? (
        <>
          <span className="truncate">{chosen.name}</span>
          {chosen.urgent && <Urgent />}
          {chosen.item && <span className="truncate text-text-muted">· {chosen.item}</span>}
        </>
      ) : null}
      invalid={invalid} triggerRef={ref}
      triggerClassName="gap-1.5" optionClassName="gap-2 py-1.75" listClassName="w-140 max-w-[calc(100vw-2rem)]"
      groups={groups}
      empty={(q) => `No problem here matches “${q}”.`}
      renderOption={(p, query) => (
        <>
          <span className="min-w-0 flex-1 truncate">
            {marked(p.name, query)}{p.item && <span className="text-text-muted"> · {marked(p.item, query)}</span>}
          </span>
          {p.urgent && <Urgent />}
          {p.tradeId !== tradeId && <TradeBadge code={p.tradeCode} name={p.tradeName} />}
          {here(p) ? <span className="shrink-0 text-xs text-text-muted tabular-nums">{here(p)} here</span> : null}
        </>
      )}
      onPick={onPick}
      onSearch={() => setByItem(false)}
      footer={(restart) => (
        <>
          <span className="flex-1">↑↓ to move · Enter picks it and opens the next row</span>
          <button type="button" className="font-semibold text-link hover:underline" onMouseDown={(e) => { e.preventDefault(); restart(); setByItem(true); }}>
            Browse by item
          </button>
        </>
      )}
    />
  );
});

/** The red tag of a problem whose job is Urgent; the requester never picks a priority. */
export function Urgent() {
  return <span className="shrink-0 rounded-full bg-pill-overdue-bg px-1.75 py-px text-micro font-bold text-pill-overdue">Urgent</span>;
}
