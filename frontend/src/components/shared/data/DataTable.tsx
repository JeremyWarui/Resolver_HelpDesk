import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { getCoreRowModel, useReactTable } from '@tanstack/react-table';
import { Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchBox } from '@/components/shared/data/SearchBox';
import { TabBar } from '@/components/shared/data/TabBar';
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
import { groupRows } from '@/components/shared/data/groups';
import { GroupHeader } from '@/components/shared/data/GroupHeader';
import { ColumnsMenu, GroupMenu, TableFilters, type Filters } from '@/components/shared/data/TableFilters';
import { useCanAssign, useRole } from '@/lib/auth/permissions';
import { getTickets } from '@/lib/api/tickets';
import { isLive } from '@/constants/tickets';
import { useAuthStore } from '@/stores/authStore';
import { PAGE_SIZES, useUIStore } from '@/stores/uiStore';
import { flip } from '@/utils/set';
import { plural } from '@/utils/format';
import {
  COLUMNS, FILTERS, GROUPS, TICKET_SEARCH_ID, VIEWS, seesPriority,
  type ColumnId, type FilterId, type GroupBy, type TicketActions, type TicketView, type ViewConfig,
} from '@/constants/ticketColumns';
import type { BulkResult, Ticket, TicketsParams, UserRole } from '@/types';

const SELECT_TRACK = '18px';
/** The row's `px-5` on both sides and its `gap-3.5`, in pixels. */
const ROW_PADDING = 40;
const COLUMN_GAP = 14;
const NEWEST_FIRST = '-created_at';
const PANEL_ID = 'tickets-panel';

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
  /** The page's main button, beside the search in the tabs' row. */
  action?: ReactNode;
  /** A bulk result already on screen, for a visual test. */
  initialResult?: BulkResult;
}

/** The columns that start hidden. The Columns menu brings them back. */
function startHidden(config: ViewConfig, role: UserRole | null): Set<ColumnId> {
  const hidden = new Set(config.hidden);
  if (!seesPriority(role)) hidden.add('priority');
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

/** Every ticket list: its tabs, its filters and its rows. `VIEWS` says what each one shows; the server pages, sorts and searches it. */
export function DataTable({ view, params, enabled = true, onOpen, actions = {}, empty, action, initialResult }: DataTableProps) {
  'use no memo';
  const config = VIEWS[view];
  const role = useRole();
  const { tabs } = config;
  const canAssign = useCanAssign();
  const phoneList = useIsPhone() && !!config.phoneList;
  const assigns = config.bulk === 'assign' && canAssign;
  const selects = assigns || (config.bulk === 'work' && role === 'technician');

  const [urlParams] = useSearchParams();
  const { search, typed, setTyped, clear: clearSearch } = useAddressSearch();
  // The job open in the side panel, marked in the list.
  const current = Number(urlParams.get('job')) || null;
  const firstTab = tabs[0]?.key ?? 'all';
  // `?show=<tab>` opens the table on that tab, as a link from another page does.
  const [tab, setTab] = useState(() => tabs.find((t) => t.key === urlParams.get('show'))?.key ?? firstTab);
  const [filters, setFilters] = useState<Filters>({});
  const [page, setPage] = useState(0);
  const { pageSize, setPageSize } = useUIStore();
  const [ordering, setOrdering] = useState(NEWEST_FIRST);
  const [groupBy, setGroupBy] = useState<GroupBy>('none');
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState(() => startHidden(config, role));
  const { result, tinted, show, retried, undone, dismiss } = useBulkResult(initialResult);

  const narrowed = Object.fromEntries(Object.entries(filters).filter(([, id]) => id).map(([id, value]) => [FILTERS[id as FilterId], value]));
  const base: Partial<TicketsParams> = { ...config.params, ...params, ...narrowed, ...(search ? { search } : {}) };
  const tabParams = tabs.find((t) => t.key === tab)?.params ?? {};
  // A phone's list is always boxed by job card.
  const grouping = phoneList ? 'card' : groupBy;
  const groupField = GROUPS[grouping].sortField;
  const { tickets, totalTickets, loading, failed, retry, pageGone } = useTickets(
    { ...base, ...tabParams, ordering: groupField ? `${groupField},${ordering}` : ordering, page: page + 1, page_size: pageSize },
    enabled,
  );

  const me = useAuthStore((s) => s.user?.id);
  // A supervisor ticks what is live; a technician, what is theirs to move.
  const canTick = (t: Ticket) => isLive(t) && (assigns || t.assigned_to?.id === me);
  const { ticked, tick, stateOf, clear: clearTicks } = useTicks(tickets, canTick);
  if (pageGone && page > 0) setPage(page - 1);

  // Any change to what is listed starts again at page 1, with nothing ticked.
  const [listedBy, setListedBy] = useState(search);
  if (listedBy !== search) {
    setListedBy(search);
    setPage(0);
    clearTicks();
  }
  const relist = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(0); clearTicks(); };
  /** A building belongs to a campus, so choosing another campus drops it. */
  const filterBy = (id: FilterId, value: number | undefined) =>
    relist(setFilters)({ ...filters, ...(id === 'campus' ? { building: undefined } : {}), [id]: value });

  const counts = useQueries({
    queries: tabs.map((t) => ({
      queryKey: ['tickets', 'count', base, t.key],
      queryFn: () => getTickets({ ...base, ...t.params, page_size: 1 }).then((r) => r.count),
      enabled,
    })),
  });

  const allColumns = [...config.columns, ...(config.hidden ?? [])];
  const shown = allColumns.filter((id) => !hidden.has(id));
  const grid = gridOf(shown, selects);

  const onBulkResult = (next: BulkResult) => {
    show(next);
    clearTicks();
  };
  /** Assigned from its own row: it may leave this list, so it is no longer ticked; the rest stay so. */
  const onAssigned = (next: BulkResult) => {
    show(next);
    tick(tickets.filter((t) => next.jobs.some((j) => j.id === t.id)), false);
  };

  const table = useReactTable({
    data: tickets,
    columns: shown.map((id) => COLUMNS[id]),
    getCoreRowModel: getCoreRowModel(),
    getRowId: (t) => String(t.id),
    // The server sorts and pages, so the table never resets a page index of its own.
    manualSorting: true,
    manualPagination: true,
    meta: { actions, flash: tinted, onAssigned: assigns ? onAssigned : undefined },
  });
  const rowsById = new Map(table.getRowModel().rows.map((r) => [r.original.id, r]));

  const groups = useMemo(() => groupRows(tickets, grouping), [tickets, grouping]);
  const totals = useCardTotals(groups.flatMap((g) => g.card ?? []));
  const tickable = tickets.filter(canTick);

  const filtered = tab !== firstTab || Object.keys(narrowed).length > 0 || !!search;
  const clearFilters = () => {
    relist(setTab)(firstTab);
    setFilters({});
    if (search) clearSearch();
  };

  const drawRow = (ticket: Ticket) => {
    const row = rowsById.get(ticket.id);
    return row && (
      <TicketRow key={ticket.id} row={row} grid={grid} onOpen={onOpen} current={ticket.id === current} tint={!!config.tintEscalated}
        ticked={!selects ? undefined : canTick(ticket) ? ticked.has(ticket.id) : null} onTick={(on) => tick([ticket], on)} flash={tinted.get(ticket.id)} />
    );
  };

  /** Why there are no rows: the load failed, the filters hide them all, or there are none. */
  const noRows = () => {
    if (failed) {
      return <EmptyState kind="error" title="Could not load tickets" body="Check your connection. Nothing you entered was lost." action={<Button onClick={retry}>Try again</Button>} />;
    }
    if (filtered) {
      return <EmptyState kind="no-match" title="No tickets match" body="Nothing here for these filters. Try another." action={<Button variant="outline" onClick={clearFilters}>Clear filters</Button>} />;
    }
    const { whenEmpty } = config;
    const there = whenEmpty && counts[tabs.findIndex((t) => t.key === whenEmpty.tab)]?.data;
    return (
      <EmptyState kind="empty" title={empty.title} body={empty.body}
        action={there ? <Button onClick={() => relist(setTab)(whenEmpty.tab)}>{whenEmpty.label(there)}</Button> : empty.action} />
    );
  };

  const searchBox = <SearchBox id={TICKET_SEARCH_ID} label="Search tickets" placeholder="Search tickets" value={typed} onChange={setTyped} />;
  // With nothing to filter or group by, the search shares the tabs' row, so the table sits right under them.
  const hasToolbar = !!(config.filters || config.groups);
  const pager = totalTickets > PAGE_SIZES[0] && (
    <Pager page={page} pages={Math.ceil(totalTickets / pageSize)} onPage={setPage} size={pageSize} onSize={relist(setPageSize)} />
  );

  return (
    <>
      {tabs.length > 0 && (
        <div data-page-tabs className="sticky top-0 z-20 flex items-end border-b border-card-border bg-card pr-4 max-sm:block max-sm:pr-0">
          <TabBar boxed label="Show" panelId={PANEL_ID} active={tab} onSelect={relist(setTab)} className="min-w-0 flex-1 border-b-0 px-4 pt-1 pb-2.5 max-sm:px-3"
            tabs={tabs.map((t, i) => ({ key: t.key, label: t.label, count: counts[i]?.data ?? undefined }))} />
          {!hasToolbar && <div className="flex items-center gap-2 pt-1 pb-2.5 max-sm:px-3 max-sm:pt-0 max-sm:pb-2.5">{searchBox}{action}</div>}
        </div>
      )}
      <div id={PANEL_ID} className="flex flex-col gap-3 px-4 pt-4 pb-4 max-sm:px-3"
        {...(tabs.length > 0 && { role: 'tabpanel', 'aria-labelledby': `${PANEL_ID}-tab-${tab}` })}>
        {phoneList && searchBox}
        {ticked.size > 0 && config.bulk ? (
          <BulkBar mode={config.bulk} jobs={[...ticked.values()]} onClear={clearTicks} onResult={onBulkResult} />
        ) : hasToolbar && !phoneList && (
          <div className="-mt-1.5 -mb-0.5 flex min-h-10 flex-wrap items-center gap-2.5">
            {config.filters && <TableFilters ids={config.filters} filters={filters} onChange={filterBy} />}
            <span className="ml-auto flex items-center gap-2.5">
              {searchBox}
              {config.groups && <GroupMenu value={groupBy} onChange={relist(setGroupBy)} />}
              <ColumnsMenu columns={allColumns} hidden={hidden} onToggle={(id) => setHidden((ids) => flip(ids, id))} />
            </span>
          </div>
        )}

        {phoneList && !loading && tickets.length > 0 ? (
          <>
            <JobList
              groups={groups}
              totals={totals}
              note={config.groups === 'handover'}
              selected={selects ? ticked : undefined}
              canTick={canTick}
              onTick={tick}
              onOpen={onOpen}
            />
            {pager && <div className="flex justify-end">{pager}</div>}
          </>
        ) : (
          <div className="overflow-hidden rounded-sm border border-card-border bg-card">
            <div className="overflow-x-auto">
              <div role="table" aria-label="Tickets" aria-rowcount={totalTickets}>
                {!phoneList && <div role="rowgroup">
                  <div role="row" style={grid} className="grid h-13.5 items-center gap-3.5 bg-row-group px-5 text-cell font-bold text-text">
                    {selects && (
                      <span role="columnheader" className="flex">
                        <Checkbox checked={stateOf(tickable)} onCheckedChange={(on) => tick(tickable, on === true)} aria-label="Select all" disabled={!tickable.length} />
                      </span>
                    )}
                    {shown.map((id) => <HeaderCell key={id} id={id} ordering={ordering} onSort={relist(setOrdering)} />)}
                  </div>
                </div>}
                {loading ? (
                  <SkeletonRows label="Loading tickets…" className="border-t border-card-border" />
                ) : tickets.length === 0 ? (
                  <div className="border-t border-card-border">{noRows()}</div>
                ) : groups.map((g) => {
                  const open = !folded.has(g.key);
                  const live = g.jobs.filter(canTick);
                  return (
                    <div role="rowgroup" key={g.key}>
                      {g.name && (
                        <GroupHeader
                          group={g}
                          name={g.name}
                          mode={config.groups ?? 'counts'}
                          totals={g.card ? totals.get(g.card) : undefined}
                          tradeName={filters.trade ? g.jobs[0]?.trade?.name : undefined}
                          open={open}
                          onToggle={() => setFolded((keys) => flip(keys, g.key))}
                          ticked={selects && live.length > 0 ? stateOf(live) : undefined}
                          onTick={(on) => tick(live, on)}
                        />
                      )}
                      {open && g.jobs.map(drawRow)}
                    </div>
                  );
                })}
              </div>
            </div>
            {totalTickets > 0 && (
              <div className="flex min-h-11 flex-wrap items-center gap-3 border-t border-card-border px-5 py-2 text-ui text-text-muted">
                <span className="flex-1 tabular-nums">{plural(totalTickets, 'ticket')}</span>
                {pager}
              </div>
            )}
          </div>
        )}

        {config.note && (
          <p className="flex items-center gap-2 text-detail text-text-muted"><Info className="size-3.5" aria-hidden />{config.note}</p>
        )}
      </div>
      {result && <ResultToast result={result} onRetried={retried} onUndone={undone} onDone={dismiss} />}
    </>
  );
}

/** How many rows a page holds, and the way through the pages. `page` counts from 0. */
function Pager({ page, pages, onPage, size, onSize }: { page: number; pages: number; onPage: (page: number) => void; size: number; onSize: (size: number) => void }) {
  return (
    <span className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 text-ui text-text-muted">
      <label className="flex items-center gap-2">Tickets per page
        <Select value={String(size)} onValueChange={(next) => onSize(Number(next))}>
          <SelectTrigger size="sm" aria-label="Tickets per page" className="bg-card text-ui font-semibold text-text"><SelectValue /></SelectTrigger>
          <SelectContent>{PAGE_SIZES.map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
        </Select>
      </label>
      {pages > 1 && <span className="flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => onPage(page - 1)} disabled={page === 0}>Previous</Button>
        <span className="font-semibold text-text">Page {page + 1} of {pages}</span>
        <Button variant="outline" size="sm" onClick={() => onPage(page + 1)} disabled={page + 1 >= pages}>Next</Button>
      </span>}
    </span>
  );
}
