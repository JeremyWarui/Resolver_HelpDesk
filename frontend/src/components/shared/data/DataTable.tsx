import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { getCoreRowModel, useReactTable } from '@tanstack/react-table';
import { Info, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { chipClass } from '@/components/shared/data/chip';
import { FilterPills } from '@/components/shared/data/FilterPills';
import { SearchBox } from '@/components/shared/data/SearchBox';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { BulkBar } from '@/components/shared/data/BulkBar';
import { ResultToast } from '@/components/shared/data/ResultToast';
import { useTickets } from '@/hooks/tickets/useTickets';
import { useCardTotals } from '@/hooks/tickets/useCardTotals';
import { useBulkResult } from '@/hooks/tickets/useBulkResult';
import { useTicks } from '@/hooks/tickets/useTicks';
import { useAddressSearch } from '@/hooks/useAddressSearch';
import { useIsPhone } from '@/hooks/useIsPhone';
import { JobList } from '@/components/shared/data/JobList';
import { HeaderCell } from '@/components/shared/data/HeaderCell';
import { TicketRow } from '@/components/shared/data/TicketRow';
import { groupByCard, type Group } from '@/components/shared/data/groups';
import { GroupHeader } from '@/components/shared/data/GroupHeader';
import { CampusFilter, ColumnsMenu, GroupMenu, TradeFilter } from '@/components/shared/data/TableFilters';
import { useCanAssign, useRole } from '@/lib/auth/permissions';
import { getTickets } from '@/lib/api/tickets';
import { cn } from '@/lib/utils';
import { flip } from '@/utils/set';
import { COLUMNS, VIEWS, seesPriority, type ColumnId, type TicketActions, type TicketView, type ViewConfig } from '@/constants/ticketColumns';
import type { BulkResult, Ticket, TicketsParams, UserRole } from '@/types';

const PAGE_SIZE = 20;
const SELECT_TRACK = '28px';
/** The row's `px-3.5` on both sides and its `gap-3`, in pixels. */
const ROW_PADDING = 28;
const COLUMN_GAP = 12;

/** Rows a card shows on the reader's own list before Show all. */
const OWN_ROWS = 3;

interface DataTableProps {
  view: TicketView;
  /** Pinned on top of the view's own, e.g. the technician's own id. */
  params?: Partial<TicketsParams>;
  /** False holds the request back, e.g. until the signed-in user's id is known. */
  enabled?: boolean;
  /** Opens a row; a role that opens no ticket passes none. */
  onOpen?: (ticket: Ticket) => void;
  actions?: TicketActions;
  /** What an empty list says when no filter is narrowing it. */
  empty: { title: string; body: string; action?: ReactNode };
  /** A bulk result already on screen, for a visual test. */
  initialResult?: BulkResult;
  /** Opens a whole job card, from a card group cut short on the reader's own list. */
  onCard?: (cardNo: string) => void;
}

/** The columns that start hidden. The Columns menu brings them back. */
function startHidden(config: ViewConfig, role: UserRole | null, params?: Partial<TicketsParams>): Set<ColumnId> {
  const hidden = new Set(config.hidden);
  if (!seesPriority(role)) hidden.add('priority');
  // Every row is one person's, so who has it says nothing.
  if (params?.assigned_to) hidden.add('technician');
  return hidden;
}

/** The column widths every row shares. */
function gridOf(columns: ColumnId[], selects: boolean) {
  const tracks = columns.map((id) => COLUMNS[id].track);
  if (selects) tracks.unshift(SELECT_TRACK);
  // The narrowest the table can be before it scrolls: every track at its least.
  const widths = tracks.map((track) => parseInt(track.replace('minmax(', ''), 10));
  const minWidth = widths.reduce((sum, width) => sum + width, ROW_PADDING + (tracks.length - 1) * COLUMN_GAP);
  return { gridTemplateColumns: tracks.join(' '), minWidth };
}

/** Every ticket list. `VIEWS` says what each one shows; the server pages, sorts and searches it. */
export function DataTable({ view, params, enabled = true, onOpen, actions = {}, empty, initialResult, onCard }: DataTableProps) {
  'use no memo';
  const config = VIEWS[view];
  const role = useRole();
  const chips = config.chips.filter((c) => !c.roles || (role && c.roles.includes(role)));
  const canAssign = useCanAssign();
  const phoneList = useIsPhone() && !!config.phoneList;
  const selects = (config.bulk === 'assign' && canAssign) || (config.bulk === 'work' && role === 'technician');

  const [urlParams] = useSearchParams();
  const { search, typed, setTyped, clear: clearSearch } = useAddressSearch();
  // The job open in the side panel, marked in the list.
  const current = Number(urlParams.get('job')) || null;
  const firstChip = chips[0]?.key ?? 'all';
  // `?show=<chip>` opens the table on that chip, as a link from another page does.
  const [chip, setChip] = useState(() => chips.find((c) => c.key === urlParams.get('show'))?.key ?? firstChip);
  const [trade, setTrade] = useState<number | null>(null);
  const [campus, setCampus] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const [ordering, setOrdering] = useState<string | undefined>(undefined);
  const [grouped, setGrouped] = useState(!!config.groups);
  // Groups the reader folded or unfolded; a card all rated on the reader's own list starts folded.
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState(() => startHidden(config, role, params));
  const { result, tinted, show: showResult, dismiss } = useBulkResult(initialResult);

  const base: Partial<TicketsParams> = {
    ...config.params, ...params,
    ...(trade ? { trade } : {}),
    ...(campus ? { campus } : {}),
    ...(search ? { search } : {}),
  };
  const chipParams = chips.find((c) => c.key === chip)?.params ?? {};
  const { tickets, totalTickets, loading, failed, retry, pageGone } = useTickets(
    { ...base, ...chipParams, ordering, page: page + 1, page_size: PAGE_SIZE },
    enabled,
  );

  const { ticked, tick, stateOf, clear: clearTicks } = useTicks(tickets);
  if (pageGone && page > 0) setPage(page - 1);

  // Any change to what is listed starts again at page 1, with nothing ticked.
  const [listedBy, setListedBy] = useState(search);
  if (listedBy !== search) {
    setListedBy(search);
    setPage(0);
    clearTicks();
  }
  const relist = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(0); clearTicks(); };

  const counts = useQueries({
    queries: chips.map((c) => ({
      queryKey: ['tickets', 'count', base, c.key],
      queryFn: () => getTickets({ ...base, ...c.params, page_size: 1 }).then((r) => r.count),
      enabled,
    })),
  });

  const allColumns = [...config.columns, ...(config.hidden ?? [])];
  const shown = allColumns.filter((id) => !hidden.has(id));
  const grid = gridOf(shown, selects);

  const table = useReactTable({
    data: tickets,
    columns: shown.map((id) => COLUMNS[id]),
    getCoreRowModel: getCoreRowModel(),
    getRowId: (t) => String(t.id),
    // The server sorts and pages, so the table never resets a page index of its own.
    manualSorting: true,
    manualPagination: true,
    meta: { actions, flash: tinted, tint: !!config.tintEscalated },
  });
  const rowsById = new Map(table.getRowModel().rows.map((r) => [r.original.id, r]));

  const groups = useMemo(() => groupByCard(tickets, grouped), [tickets, grouped]);
  const totals = useCardTotals(groups.filter((g) => g.card).map((g) => g.card!), config.params?.mine === 1);

  const foldsAlone = (g: Group) => {
    const t = g.card ? totals.get(g.card) : undefined;
    return config.groups === 'own' && !!t && t.rated === t.kept;
  };
  const isFolded = (g: Group) => toggled.has(g.key) !== foldsAlone(g);
  /** A card on the reader's own list shows its first few jobs. */
  const cutShort = (g: Group) => config.groups === 'own' && g.card != null;
  const jobsOn = (g: Group) => (g.card ? totals.get(g.card)?.jobs : undefined) ?? g.jobs.length;

  const filtered = chip !== firstChip || trade != null || campus != null || !!search;
  const clearFilters = () => {
    relist(setChip)(firstChip);
    setTrade(null);
    setCampus(null);
    if (search) clearSearch();
  };

  const onResult = (next: BulkResult) => {
    showResult(next);
    clearTicks();
  };

  const drawRow = (ticket: Ticket) => {
    const row = rowsById.get(ticket.id);
    return row && (
      <TicketRow key={ticket.id} row={row} grid={grid} onOpen={onOpen} current={ticket.id === current} tint={!!config.tintEscalated}
        ticked={selects ? ticked.has(ticket.id) : undefined} onTick={(on) => tick([ticket], on)} flash={tinted.get(ticket.id)} />
    );
  };

  /** Why there are no rows: the load failed, the filters hide them all, or there are none. */
  const noRows = () => {
    if (failed) {
      return <EmptyState kind="error" title="Could not load jobs" body="Check your connection. Nothing you entered was lost." action={<Button onClick={retry}>Try again</Button>} />;
    }
    if (filtered) {
      return <EmptyState kind="no-match" title="No jobs match" body="Nothing here for these filters. Try another." action={<Button variant="outline" onClick={clearFilters}>Clear filters</Button>} />;
    }
    const { whenEmpty } = config;
    const there = whenEmpty && counts[chips.findIndex((c) => c.key === whenEmpty.chip)]?.data;
    return (
      <EmptyState kind="empty" title={empty.title} body={empty.body}
        action={there ? <Button onClick={() => relist(setChip)(whenEmpty.chip)}>{whenEmpty.label(there)}</Button> : empty.action} />
    );
  };

  return (
    <div className="flex flex-col gap-3.5">
      {!config.bare && <div className={cn('flex items-center gap-2', phoneList ? 'flex-nowrap' : 'flex-wrap')}>
        {chips.length > 0 && (
          <FilterPills
            pills={chips.map((c, i) => ({ key: c.key, label: c.label, count: counts[i]?.data ?? undefined }))}
            active={chip}
            onChange={relist(setChip)}
            className={cn(phoneList && '-mx-3 flex-nowrap overflow-x-auto px-3 [scrollbar-width:none]')}
          />
        )}
        {search && !config.search && (
          <button
            type="button"
            onClick={clearSearch}
            className={chipClass(false)}
            aria-label={`Clear the search for ${search}`}
          >
            “{search}” <X className="size-3.5" aria-hidden />
          </button>
        )}
        <span className="flex-1" />
        {config.search && !phoneList && <SearchBox label="Search tickets" placeholder={config.search} value={typed} onChange={setTyped} />}
        {!phoneList && !config.search && (
          <div className="flex items-center gap-2">
            {config.campusFilter && <CampusFilter value={campus} onChange={relist(setCampus)} />}
            {config.tradeFilter && <TradeFilter value={trade} onChange={relist(setTrade)} />}
            {config.groups && <GroupMenu grouped={grouped} onChange={setGrouped} />}
            <ColumnsMenu columns={allColumns} hidden={hidden} onToggle={(id) => setHidden((ids) => flip(ids, id))} />
          </div>
        )}
      </div>}

      {phoneList && !loading && tickets.length > 0 ? (
        <JobList
          groups={groups}
          totals={totals}
          note={config.groups === 'handover'}
          selected={selects ? ticked : undefined}
          onTick={tick}
          onOpen={onOpen}
        />
      ) : (
      <div className="overflow-x-auto rounded-lg border border-card-border bg-card">
        <div role="table" aria-label="Tickets" aria-rowcount={totalTickets}>
          {!phoneList && <div role="rowgroup">
            <div role="row" style={grid} className="grid h-9.5 items-center gap-3 px-3.5 text-ui font-bold text-text-body">
              {selects && (
                <span role="columnheader">
                  <Checkbox checked={stateOf(tickets)} onCheckedChange={(on) => tick(tickets, on === true)} aria-label="Select all" disabled={!tickets.length} />
                </span>
              )}
              {shown.map((id) => <HeaderCell key={id} id={id} ordering={ordering} onSort={relist(setOrdering)} />)}
            </div>
          </div>}
          {loading ? (
            <SkeletonRows label="Loading jobs…" className="border-t border-divider" />
          ) : tickets.length === 0 ? (
            <div className="border-t border-divider">{noRows()}</div>
          ) : groups.map((g) => (
            <div role="rowgroup" key={g.card ?? 'single'}>
              {g.header && (
                <GroupHeader
                  group={g}
                  mode={config.groups ?? 'counts'}
                  totals={g.card ? totals.get(g.card) : undefined}
                  tradeName={trade != null ? g.jobs[0]?.trade?.name : undefined}
                  open={!isFolded(g)}
                  onToggle={() => setToggled((keys) => flip(keys, g.key))}
                  ticked={selects ? stateOf(g.jobs) : undefined}
                  onTick={(on) => tick(g.jobs, on)}
                />
              )}
              {!isFolded(g) && (cutShort(g) ? g.jobs.slice(0, OWN_ROWS) : g.jobs).map(drawRow)}
              {!isFolded(g) && cutShort(g) && jobsOn(g) > OWN_ROWS && onCard && (
                <div className="border-t border-divider px-3.5 py-2">
                  <button type="button" onClick={() => onCard(g.card!)} className="text-detail font-semibold text-link">
                    Show all {jobsOn(g)} jobs
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      )}

      {config.note && (
        <p className="flex items-center gap-2 text-detail text-text-muted"><Info className="size-3.5" aria-hidden />{config.note}</p>
      )}

      <Pager page={page} pages={Math.ceil(totalTickets / PAGE_SIZE)} total={totalTickets} onPage={setPage} />

      {ticked.size > 0 && config.bulk && <BulkBar mode={config.bulk} jobs={[...ticked.values()]} onClear={clearTicks} onResult={onResult} />}
      {result && ticked.size === 0 && (
        <ResultToast result={result} onResult={onResult} onDone={dismiss} />
      )}
    </div>
  );
}

/** How many jobs there are, and the way through their pages. `page` counts from 0. */
function Pager({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (page: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between gap-3 text-ui text-text-muted">
      <span className="tabular-nums">{total} jobs</span>
      <span className="flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => onPage(page - 1)} disabled={page === 0}>Previous</Button>
        <span className="font-semibold text-text">Page {page + 1} of {pages}</span>
        <Button variant="outline" size="sm" onClick={() => onPage(page + 1)} disabled={page + 1 >= pages}>Next</Button>
      </span>
    </div>
  );
}
