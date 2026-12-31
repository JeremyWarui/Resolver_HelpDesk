// Picks an issue by typing. The facility's most reported come first.
// Picking one from another kind of work moves the row there.

import { forwardRef, useState } from 'react';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { marked } from '@/components/shared/request/match';
import { SearchPicker } from '@/components/shared/request/SearchPicker';
import type { FacilityTypeValue } from '@/constants/catalogue';
import type { CatalogItem } from '@/lib/api/catalogue';

/** A problem the sheet can offer, with the kind of work it routes to. */
export type Problem = CatalogItem & { tradeId: number; tradeName: string; tradeCode: string };

const shownAt = (p: Problem, type: FacilityTypeValue | null) => !type || !p.shown_in || p.shown_in.includes(type);

/** Words people use for the same thing, by how each starts. */
const SAME = [['leak', 'drip', 'burst'], ['block', 'clog'], ['blown', 'burn'], ['bulb', 'light', 'tube'], ['overflow', 'flood'],
  ['power', 'electric', 'outage'], ['sink', 'basin'], ['socket', 'plug'], ['wifi', 'internet'], ['paint', 'repaint']];
/** Words that do not say what the thing is. */
const FILLER = new Set('a an the my our is are in on of has there it and not wont cant cannot out working broken faulty dead'.split(' '));

const wordsOf = (text: string) => text.toLowerCase().replace(/['’-]/g, '').split(/[^a-z0-9]+/).filter(Boolean);

/** Whether a word of the problem or its item starts with each word typed, less its ending, or with one that means the same. */
function matches(p: Problem, q: string): boolean {
  const text = wordsOf(`${p.name} ${p.item ?? ''}`);
  const typed = wordsOf(q);
  const telling = typed.filter((w) => !FILLER.has(w));
  return (telling.length ? telling : typed).every((w) => {
    const starts = SAME.find((group) => group.some((s) => w.startsWith(s))) ?? [w.replace(/(?<=.{3})(ing|es|ed|s)$/, '')];
    return text.some((t) => starts.some((s) => t.startsWith(s)));
  });
}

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
  /** `said` is what was typed when the problem picked does not match it, or empty. */
  onPick: (problem: Problem, said: string) => void;
}>(function IssuePicker({ problems, tradeId, facilityName, facilityType, counts, value, label, invalid, onPick }, ref) {
  const [byItem, setByItem] = useState(false);
  const chosen = problems.find((p) => p.id === value);
  const here = (p: Problem) => counts?.[String(p.id)] ?? 0;

  const oursFirst = (a: Problem, b: Problem) => Number(b.tradeId === tradeId) - Number(a.tradeId === tradeId);

  const groups = (query: string) => {
    const offered = problems.filter((p) => shownAt(p, facilityType));
    if (byItem && !query) {
      const ours = offered.filter((p) => p.tradeId === tradeId);
      const items = [...new Set(ours.map((p) => p.item ?? 'Other issues'))].sort();
      return items.map((item) => ({ heading: item, items: ours.filter((p) => (p.item ?? 'Other issues') === item) }));
    }
    const hits = offered.filter((p) => (query ? matches(p, query) : p.tradeId === tradeId));
    if (!hits.length) return [{ heading: 'No match. Describe it instead', items: offered.filter((p) => p.asks_description).sort(oursFirst) }];
    const reported = hits.filter((p) => here(p) > 0 && p.tradeId === tradeId).sort((a, b) => here(b) - here(a) || a.name.localeCompare(b.name));
    const rest = hits.filter((p) => !reported.includes(p))
      .sort((a, b) => oursFirst(a, b) || a.name.localeCompare(b.name));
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
          {p.tradeId !== tradeId && <TradeBadge code={p.tradeCode} name={p.tradeName} />}
          {here(p) ? <span className="shrink-0 text-xs text-text-muted tabular-nums">{here(p)} here</span> : null}
        </>
      )}
      onPick={(p, typed) => onPick(p, matches(p, typed) ? '' : typed)}
      onSearch={() => setByItem(false)}
      footer={(restart) => (
        <>
          <span className="flex-1 max-sm:hidden">↑↓ to move · Enter to pick</span>
          <button type="button" className="font-semibold text-link hover:underline" onMouseDown={(e) => { e.preventDefault(); restart(); setByItem(true); }}>
            Browse by item
          </button>
        </>
      )}
    />
  );
});
