import { ChevronDown, ChevronRight } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { CardProgress } from '@/components/shared/data/CardProgress';
import { kept, type Group } from '@/components/shared/data/groups';
import { isDone } from '@/constants/tickets';
import type { Ticket } from '@/types';
import { plural } from '@/utils/format';

/** The heading over one group's rows, which folds them away. A job card's says who sent it and how far it has got. */
export function GroupHeader({ group, card, withCampus, open, onToggle, ticked, onTick }: {
  group: Group;
  /** Every job on the card, the ones on other pages too. */
  card?: Ticket[];
  /** The table covers several campuses, so a card says whose it is. */
  withCampus: boolean;
  open: boolean;
  onToggle: () => void;
  /** Undefined when nothing in it can be ticked. */
  ticked?: boolean | 'indeterminate';
  onTick: (on: boolean) => void;
}) {
  const all = card && kept(card);
  const buildings = new Set(all?.map((t) => t.facility)).size;
  const line = all
    ? [card[0].raised_by.full_name, withCampus && card[0].requester_campus.name, plural(all.length, 'job'), buildings > 1 && `${buildings} buildings`].filter(Boolean).join(', ')
    : plural(group.jobs.length, 'job');
  const done = all?.filter(isDone).length ?? 0;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div data-group className="flex items-center gap-2.5 max-sm:flex-wrap max-sm:gap-y-0.5">
      {ticked !== undefined && <Checkbox className="max-sm:hidden" checked={ticked} onCheckedChange={(on) => onTick(on === true)} aria-label={`Select all on ${group.name}`} />}
      <button type="button" onClick={onToggle} aria-expanded={open} className="inline-flex min-h-8.5 items-center gap-2 font-semibold whitespace-nowrap">
        <Chevron className="size-3.5 text-text-muted" aria-hidden />{group.name}
      </button>
      <span className="min-w-0 flex-1 truncate text-sm text-text-muted max-sm:order-3 max-sm:basis-full">{line}</span>
      {all && <>
        <span className="text-ui text-text-muted tabular-nums max-sm:ml-auto">{done} of {all.length} done</span>
        <CardProgress done={done} of={all.length} className="w-22.5 max-sm:w-15" />
      </>}
    </div>
  );
}
