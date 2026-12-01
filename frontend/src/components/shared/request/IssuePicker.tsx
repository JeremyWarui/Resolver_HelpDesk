// The Issue cell (S5d): type to search the problem and its item together, the
// problems most reported at the facility first, only those shown at its type.
// A match from another kind of work carries its trade; picking it moves the row.

import { forwardRef, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { marked } from '@/components/shared/request/match';
import { cn } from '@/lib/utils';
import { FIELD } from '@/components/shared/forms/field';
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
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [byItem, setByItem] = useState(false);
  const [active, setActive] = useState(0);
  const field = useRef<HTMLDivElement>(null);
  const chosen = problems.find((p) => p.id === value);
  const query = q.trim().toLowerCase();

  const groups = useMemo(() => {
    const here = (p: Problem) => counts?.[String(p.id)] ?? 0;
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
    ].filter((g) => g.items.length);
  }, [problems, facilityType, byItem, query, tradeId, counts, facilityName]);
  const options = groups.flatMap((g) => g.items);

  const show = (next: boolean) => {
    setOpen(next);
    setQ('');
    setByItem(false);
    setActive(0);
  };
  const pick = (p: Problem, next: boolean) => {
    onPick(p, next);
    show(false);
  };

  return (
    <Popover open={open} onOpenChange={show}>
      <PopoverAnchor asChild>
        <div ref={field} className="min-w-0 flex-1">
          {open ? (
            <label className={cn(FIELD, 'flex items-center gap-2 border border-ring bg-card px-2.5 ring-3 ring-ring/50')}>
              <Search className="size-3.75 shrink-0 text-text-muted" aria-hidden />
              <input
                autoFocus
                role="combobox"
                aria-expanded
                aria-controls={`${label}-options`}
                aria-label={label}
                aria-activedescendant={options[active] ? `problem-${label}-${options[active].id}` : undefined}
                value={q}
                onChange={(e) => { setQ(e.target.value); setByItem(false); setActive(0); }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, options.length - 1)); }
                  else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
                  else if (e.key === 'Enter') { e.preventDefault(); if (options[active]) pick(options[active], true); }
                }}
                placeholder="Search problems"
                className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-text-muted"
              />
            </label>
          ) : (
            <button ref={ref} type="button" aria-label={label} aria-invalid={invalid || undefined} onClick={() => show(true)}
              className={cn(FIELD, 'flex w-full items-center gap-1.5 border bg-card px-2.5 text-left')}>
              {chosen ? (
                <>
                  <span className="truncate">{chosen.name}</span>
                  {chosen.urgent && <Urgent />}
                  {chosen.item && <span className="truncate text-text-muted">· {chosen.item}</span>}
                </>
              ) : <span className="text-text-muted">Choose an issue</span>}
              <span className="flex-1" />
              <ChevronDown className="size-3.5 shrink-0 text-text-muted" aria-hidden />
            </button>
          )}
        </div>
      </PopoverAnchor>
      <PopoverContent align="start" onOpenAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => { if (field.current?.contains(e.target as Node)) e.preventDefault(); }}
        className="w-140 max-w-[calc(100vw-2rem)] rounded-xl p-0 pt-1 pb-2">
        <div id={`${label}-options`} role="listbox" aria-label="Problems" className="max-h-90 overflow-y-auto">
          {groups.length === 0 && <p className="px-3 py-2 text-ui text-text-muted">No problem here matches “{q}”.</p>}
          {groups.map((g) => (
            <div key={g.heading} role="group" aria-label={g.heading}>
              <p className="px-3 pt-2 pb-1 text-micro font-bold tracking-[0.06em] text-text-quiet uppercase">{g.heading}</p>
              {g.items.map((p) => {
                const i = options.indexOf(p);
                const here = counts?.[String(p.id)];
                return (
                  <div key={p.id} id={`problem-${label}-${p.id}`} role="option" aria-selected={i === active}
                    onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); pick(p, false); }}
                    className={cn('mx-1 flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.75 text-ui', i === active && 'bg-row-selected')}>
                    <span className="min-w-0 flex-1 truncate">
                      {marked(p.name, query)}{p.item && <span className="text-text-muted"> · {marked(p.item, query)}</span>}
                    </span>
                    {p.urgent && <Urgent />}
                    {p.tradeId !== tradeId && <TradeBadge code={p.tradeCode} name={p.tradeName} />}
                    {here ? <span className="shrink-0 text-xs text-text-muted tabular-nums">{here} here</span> : null}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <p className="mx-3 mt-1.5 flex items-center gap-2 border-t border-divider pt-2 text-xs text-text-muted">
          <span className="flex-1">↑↓ to move · Enter picks it and opens the next row</span>
          <button type="button" className="font-semibold text-link hover:underline" onMouseDown={(e) => { e.preventDefault(); setQ(''); setByItem(true); setActive(0); }}>
            Browse by item
          </button>
        </p>
      </PopoverContent>
    </Popover>
  );
});

/** The red tag of a problem whose job is Urgent; the requester never picks a priority. */
export function Urgent() {
  return <span className="shrink-0 rounded-full bg-pill-overdue-bg px-1.75 py-px text-micro font-bold text-pill-overdue">Urgent</span>;
}
