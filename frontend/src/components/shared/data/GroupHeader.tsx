import { ChevronDown, ChevronRight } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { CardProgress } from '@/components/shared/data/CardProgress';
import { cardNote, doneOf, kept, type Group } from '@/components/shared/data/groups';
import { isDone } from '@/constants/tickets';
import type { ViewConfig } from '@/constants/ticketColumns';
import type { CardTotals } from '@/types';
import { formatDate } from '@/utils/date';
import { plural } from '@/utils/format';

/** What a group's line says beside its name, by table. */
type Mode = NonNullable<ViewConfig['groups']>;

const join = (parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' · ');

/** The line for tickets raised alone, which have no job card. */
function singlesLine(group: Group, mode: Mode): string {
  const n = group.jobs.length;
  if (mode === 'own') return plural(n, 'ticket');
  if (mode !== 'campus') return plural(n, 'job');
  const campuses = new Set(group.jobs.map((t) => t.requester_campus?.name)).size;
  return join([plural(campuses, 'campus', 'campuses'), plural(n, 'job')]);
}

/** The line for a job card. `tradeName` is the trade the table is narrowed to. */
function cardLine(group: Group, mode: Mode, totals?: CardTotals, tradeName?: string): string {
  if (mode === 'handover') return cardNote(group, totals);

  const shown = group.jobs.length;
  const size = plural(totals?.jobs ?? shown, 'job');
  if (mode === 'campus') return join([totals?.requester, group.jobs[0]?.requester_campus?.name, size]);
  if (!totals) return size;

  const facilities = totals.facilities > 1 && `${totals.facilities} facilities`;
  if (mode === 'own') {
    return join([`Raised ${formatDate(totals.raised)}`, size, facilities, totals.rated === totals.kept && 'all rated']);
  }
  const onlyTrade = totals.trades.length === 1 && totals.trades[0];
  const partShown = tradeName && totals.jobs > shown && `showing ${shown} ${tradeName}`;
  return join([totals.requester, size, facilities, onlyTrade || partShown]);
}

/** How much of the group is done. Tickets raised alone are counted from the rows on this page. */
function progressOf(group: Group, mode: Mode, totals?: CardTotals) {
  if (totals) return { done: totals.done, of: totals.kept };
  if (group.card || (mode !== 'campus' && mode !== 'own')) return null;
  return { done: group.jobs.filter(isDone).length, of: kept(group.jobs).length };
}

/** The heading row over one job card's jobs, which folds them away. */
export function GroupHeader({ group, mode, totals, tradeName, open, onToggle, ticked, onTick }: {
  group: Group;
  mode: Mode;
  totals?: CardTotals;
  /** The trade the table is narrowed to. */
  tradeName?: string;
  open: boolean;
  onToggle: () => void;
  /** Undefined when the table does not tick rows. */
  ticked?: boolean | 'indeterminate';
  onTick: (on: boolean) => void;
}) {
  const name = group.card ?? 'Single tickets';
  const line = group.card ? cardLine(group, mode, totals, tradeName) : singlesLine(group, mode);
  const progress = progressOf(group, mode, totals);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div role="row" data-group className="box-content flex h-10 items-center gap-3 border-t border-card-border bg-row-group px-3.5 text-ui">
      <span role="cell" className="flex min-w-0 flex-1 items-center gap-3">
        {ticked !== undefined && (
          <Checkbox checked={ticked} onCheckedChange={(on) => onTick(on === true)} aria-label={`Select all on ${name}`} />
        )}
        <button type="button" onClick={onToggle} aria-expanded={open} aria-label={open ? `Collapse ${name}` : `Expand ${name}`} className="text-text-muted">
          <Chevron className="size-3.5" />
        </button>
        <span className="font-semibold">{name}</span>
        <span className="truncate text-text-muted">{line}</span>
        {progress && (
          <span className="ml-auto flex shrink-0 items-center gap-2">
            <span className="text-xs tabular-nums text-text-muted">{doneOf(progress)}</span>
            <CardProgress done={progress.done} of={progress.of} className="w-22.5" />
          </span>
        )}
      </span>
    </div>
  );
}
