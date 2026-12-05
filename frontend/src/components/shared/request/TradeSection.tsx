// One kind of work on a request, which goes to its own section: its facilities
// and their issues. On a phone the kind is picked above, so the card's head is
// left out.

import { ChevronDown, ChevronRight, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { FacilityBlock } from '@/components/shared/request/FacilityBlock';
import { newFacility, tally, type Gap, type IssueDraft, type TradeDraft } from '@/components/shared/request/draft';
import type { Problem } from '@/components/shared/request/IssuePicker';
import type { CatalogTrade } from '@/lib/api/catalogue';
import type { Facility } from '@/types';
import { plural } from '@/utils/format';

export function TradeSection({ draft, trade, facilities, problems, tenant, shownOnPhone, gap, onChange, onMove, onRemove }: {
  draft: TradeDraft;
  trade: CatalogTrade;
  facilities: Facility[];
  /** Every active problem, of every kind of work. */
  problems: Problem[];
  /** The requester, the tenant a Staff Quarters job starts with. */
  tenant: string;
  /** The kind of work a phone has picked; the others wait their turn. */
  shownOnPhone: boolean;
  /** What stops the request going, when it is in this section. */
  gap: Gap | null;
  onChange: (draft: TradeDraft) => void;
  /** An issue in block `blockKey` takes a problem from another kind of work, and moves there. */
  onMove: (blockKey: number, issue: IssueDraft, tradeId: number) => void;
  onRemove: () => void;
}) {
  const { jobs, facilities: places } = tally([draft]);
  const setBlocks = (blocks: TradeDraft['facilities']) => onChange({ ...draft, facilities: blocks });
  // Issues are numbered through the section: each block starts after the ones above it.
  const starts = draft.facilities.map((_, i) => 1 + draft.facilities.slice(0, i).reduce((sum, b) => sum + b.issues.length, 0));

  return (
    <section aria-label={trade.name} className={cn('flex-col gap-3 sm:block sm:overflow-hidden sm:rounded-lg sm:border sm:border-card-border sm:bg-card',
      shownOnPhone ? 'flex' : 'hidden')}>
      <div className="hidden items-center gap-2.5 px-4 py-3 sm:flex">
        <button type="button" aria-expanded={draft.open} aria-label={draft.open ? `Collapse ${trade.name}` : `Expand ${trade.name}`}
          onClick={() => onChange({ ...draft, open: !draft.open })} className="text-text-muted">
          {draft.open ? <ChevronDown className="size-3.75" /> : <ChevronRight className="size-3.75" />}
        </button>
        <TradeBadge code={trade.code} />
        <span className="text-sm font-bold">{trade.name}</span>
        <span className="text-detail text-text-muted">{plural(jobs, 'job')} · {plural(places, 'facility', 'facilities')}</span>
        <span className="flex-1" />
        <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove ${trade.name}`} onClick={onRemove}><X className="size-3.75" /></Button>
      </div>

      {draft.open && (
        <div className="flex flex-col gap-3 sm:gap-0 sm:border-t sm:border-divider sm:px-4 sm:pb-1">
          {draft.facilities.map((block, i) => (
            <FacilityBlock
              key={block.key}
              block={block}
              facilities={facilities}
              tenant={tenant}
              problems={problems}
              tradeId={trade.id}
              onMove={(issue, to) => onMove(block.key, issue, to)}
              first={i === 0}
              start={starts[i]}
              gap={gap}
              onChange={(next) => setBlocks(draft.facilities.map((b) => (b.key === block.key ? next : b)))}
              onRemove={() => (draft.facilities.length > 1 ? setBlocks(draft.facilities.filter((b) => b.key !== block.key)) : onRemove())}
            />
          ))}
          <div className="sm:grid sm:grid-cols-[24px_1fr] sm:gap-x-2.5 sm:border-t sm:border-divider sm:pt-1 sm:pb-2.5">
            <Button variant="outline" onClick={() => setBlocks([...draft.facilities, newFacility()])}
              className="h-10 w-full border-dashed bg-card sm:col-start-2 sm:h-8 sm:w-auto sm:justify-self-start sm:border-0 sm:bg-transparent sm:px-0 sm:text-link sm:hover:bg-transparent">
              <Plus className="size-3.5" />Add facility
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
