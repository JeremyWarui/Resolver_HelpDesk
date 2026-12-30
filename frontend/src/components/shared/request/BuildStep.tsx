// The first step of a request: its kinds of work, their facilities and issues.

import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FilterPills } from '@/components/shared/data/FilterPills';
import { FIELD } from '@/components/shared/forms/field';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { TradeSection } from '@/components/shared/request/TradeSection';
import { tally } from '@/components/shared/request/draft';
import type { RequestDraft } from '@/hooks/tickets/useRequestDraft';
import type { CatalogTrade } from '@/lib/api/catalogue';
import { cn } from '@/lib/utils';
import type { Facility } from '@/types';
import { plural } from '@/utils/format';

const FIRST_STEP = 'Pick the kind of work first. You can add more kinds before you send.';

export function BuildStep({ draft, facilities, tenant, contact, onContact, onCancel, onReview }: {
  draft: RequestDraft;
  facilities: Facility[];
  /** The requester's name, filled in as the tenant at Staff Quarters. */
  tenant: string;
  contact: string;
  onContact: (contact: string) => void;
  onCancel: () => void;
  onReview: () => void;
}) {
  const { catalog, trades, gap, shown } = draft;
  const { jobs, facilities: places } = tally(trades);
  const goesTo = trades.map((t) => catalog.find((c) => c.id === t.tradeId)?.name).join(', ');

  /** A phone's chip: the kind of work on screen says how many jobs it has. */
  const chipLabel = (trade: CatalogTrade) => {
    if (trade.id !== shown) return <TradeBadge code={trade.code} name={trade.name} className="text-ui font-semibold text-text-body" />;
    const written = trades.find((t) => t.tradeId === trade.id);
    return written ? `${trade.name} · ${tally([written]).jobs}` : trade.name;
  };

  return (
    <>
      <div className="flex flex-col gap-2 px-3.5 pt-3 pb-1 sm:hidden">
        <span className="text-xs font-semibold text-text-muted">KIND OF WORK</span>
        <FilterPills
          className="flex-nowrap overflow-x-auto [scrollbar-width:none] [&>button]:h-8.5"
          active={String(shown ?? '')}
          onChange={(key) => draft.add(Number(key))}
          pills={catalog.map((t) => ({ key: String(t.id), label: chipLabel(t) }))}
        />
        {trades.length === 0 && <p className="text-detail text-text-muted">{FIRST_STEP}</p>}
      </div>

      {/* Each section clips its corners, so without shrink-0 it would squeeze to fit and hide its rows instead of the body scrolling. */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto *:shrink-0 px-3.5 py-2 sm:px-6 sm:py-4">
        {trades.map((t) => {
          const trade = catalog.find((c) => c.id === t.tradeId);
          return trade && (
            <TradeSection
              key={t.tradeId}
              draft={t}
              trade={trade}
              facilities={facilities}
              problems={draft.problems}
              tenant={tenant}
              shownOnPhone={t.tradeId === shown}
              gap={gap?.tradeId === t.tradeId ? gap : null}
              onChange={draft.update}
              onMove={(blockKey, issue, to) => draft.move(t.tradeId, blockKey, issue, to)}
              onRemove={() => draft.remove(t.tradeId)}
            />
          );
        })}
        <AddKind trades={catalog.filter((c) => !trades.some((t) => t.tradeId === c.id))} none={trades.length === 0} onAdd={draft.add} />
      </div>

      <footer className="flex items-center gap-3 border-t border-divider bg-card px-3.5 pt-3 pb-5 sm:px-6 sm:py-3.5">
        <span role={gap ? 'alert' : undefined} className={cn('flex-1 text-ui', gap && 'text-pill-overdue')}>
          {gap?.text ?? (
            <>
              <b className="font-bold">{plural(jobs, 'job')}</b>{' '}
              <span className="text-text-muted">
                · {plural(places, 'facility', 'facilities')}
                {goesTo && <span className="hidden sm:inline"> · goes to {goesTo}</span>}
              </span>
            </>
          )}
        </span>
        <Input aria-label="Contact number" placeholder="Contact number (optional)" value={contact} onChange={(e) => onContact(e.target.value)}
          className={cn(FIELD, 'hidden w-55 px-2.5 sm:block')} />
        <Button variant="ghost" className="hidden sm:inline-flex" onClick={onCancel}>Cancel</Button>
        <Button className="h-11 px-5.5 sm:h-9 sm:px-3" disabled={jobs === 0} onClick={onReview}>
          <span className="sm:hidden">Review</span><span className="hidden sm:inline">Review and submit</span>
        </Button>
      </footer>
    </>
  );
}

/** The kinds of work not on the request yet, to add one. A computer only; a phone picks from the chips. */
function AddKind({ trades, none, onAdd }: { trades: CatalogTrade[]; none: boolean; onAdd: (id: number) => void }) {
  if (trades.length === 0) return null;
  return (
    <div className="hidden flex-wrap items-center gap-2 rounded-lg border border-dashed border-control-border bg-card px-4 py-2.5 sm:flex">
      <span className="inline-flex items-center gap-1.5 text-ui font-semibold text-link"><Plus className="size-3.5" aria-hidden />{none ? 'Pick a kind of work' : 'Add another kind of work'}</span>
      <span className="flex-1" />
      {trades.map((t) => (
        <Button key={t.id} variant="outline" className="h-8" onClick={() => onAdd(t.id)} aria-label={`Add ${t.name}`}>
          <TradeBadge code={t.code} name={t.name} />
        </Button>
      ))}
      {none && <p className="basis-full text-detail text-text-muted">{FIRST_STEP}</p>}
    </div>
  );
}
