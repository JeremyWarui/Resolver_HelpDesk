import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { PageTabs } from '@/components/layout/PageHeader';
import { BulkBar } from '@/components/shared/data/BulkBar';
import { GroupHeader } from '@/components/shared/data/GroupHeader';
import { groupRows } from '@/components/shared/data/groups';
import { Pager } from '@/components/shared/data/Pager';
import { ResultToast } from '@/components/shared/data/ResultToast';
import { Bad, RowTable } from '@/components/shared/data/RowTable';
import { SearchBox } from '@/components/shared/data/SearchBox';
import { TabBar } from '@/components/shared/data/TabBar';
import { ColumnsMenu, GroupMenu, TableFilters, type Filters } from '@/components/shared/data/TableFilters';
import { LoadFailed, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { AssigneeSelect, PrioritySelect } from '@/components/shared/ticket/CellSelect';
import { COLUMNS, FILTERS, GROUPS, PAGE_SEARCH_ID, VIEWS, type ColumnId, type FilterId, type GroupBy, type TicketView } from '@/constants/ticketColumns';
import { escalatedTo, isLive } from '@/constants/tickets';
import { useAddressSearch } from '@/hooks/useAddressSearch';
import { useBulkResult } from '@/hooks/tickets/useBulkResult';
import { useCards } from '@/hooks/tickets/useCards';
import { useTickets } from '@/hooks/tickets/useTickets';
import { useTicks } from '@/hooks/tickets/useTicks';
import { getTickets } from '@/lib/api/tickets';
import { useCanAssign, useRole } from '@/lib/auth/permissions';
import { useUIStore } from '@/stores/uiStore';
import type { BulkResult, Ticket, TicketsParams } from '@/types';
import { withParam } from '@/utils/address';
import { flip } from '@/utils/set';

const PANEL_ID = 'tickets-panel';
/** An escalated row's colour, by the level it reached. */
const ESCALATED_ROW = { hos: 'bg-row-with-hos hover:bg-row-with-hos', hod: 'bg-row-with-hod hover:bg-row-with-hod' } as const;

/** Every ticket table: its tabs, its filters and its rows. `VIEWS` says what each one shows; the server pages, sorts and searches it. */
export function DataTable({ view, onOpen, empty, action }: {
  view: TicketView;
  /** Opens a row, with the ids of the rows on the page; a role that opens no ticket passes none. */
  onOpen?: (ticket: Ticket, list: number[]) => void;
  /** What an empty list says when no filter is narrowing it. */
  empty: string;
  /** The page's main button, beside the search in the tabs' row. */
  action?: ReactNode;
}) {
  const config = VIEWS[view];
  const { tabs, overseen } = config;
  const role = useRole();
  const canAssign = useCanAssign();
  const assigns = !!overseen && canAssign;

  const [address, setAddress] = useSearchParams();
  const { search, typed, setTyped } = useAddressSearch();
  const tab = tabs.find((t) => t.key === address.get('show')) ?? tabs[0];
  const filters: Filters = Object.fromEntries((overseen ?? []).flatMap((id) => { const value = address.get(id); return value ? [[id, value]] : []; }));
  const [page, setPage] = useState(0);
  const { pageSize } = useUIStore();
  const [ordering, setOrdering] = useState('-created_at');
  const [groupBy, setGroupBy] = useState<GroupBy>('none');
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  // Priority is the HOS's to set, so it starts out of sight for anyone else.
  const [hidden, setHidden] = useState<ReadonlySet<ColumnId>>(() => new Set([...(config.hidden ?? []), ...(role === 'hos' ? [] : ['priority' as const])]));
  const { result, tinted, show, retried, undone, dismiss } = useBulkResult();

  const narrowed = Object.fromEntries(Object.entries(filters).map(([id, value]) => [FILTERS[id as FilterId], Number(value)]));
  const base: TicketsParams = { ...config.params, ...narrowed, ...(search ? { search } : {}) };
  const groupField = GROUPS[groupBy].sortField;
  const { tickets, totalTickets, loading, failed, retry, pageGone } = useTickets(
    { ...base, ...tab.params, ordering: groupField ? `${groupField},${ordering}` : ordering, page: page + 1, page_size: pageSize },
  );
  const counts = useQueries({
    queries: tabs.map((t) => ({
      queryKey: ['tickets', 'count', base, t.key],
      queryFn: () => getTickets({ ...base, ...t.params, page_size: 1 }).then((r) => r.count),
    })),
  });

  const { ticked, tick, stateOf, clear: clearTicks } = useTicks(tickets, isLive);
  if (pageGone && page > 0) setPage(page - 1);

  // Any change to what is listed starts again at page 1, with nothing ticked.
  const listing = [search, tab.key, groupBy, JSON.stringify(filters), ordering].join('|');
  const [listed, setListed] = useState(listing);
  if (listed !== listing) {
    setListed(listing);
    setPage(0);
    clearTicks();
  }
  // A building belongs to a campus, so choosing another campus drops it.
  const put = (key: string, value: string | undefined) => setAddress(withParam(key, value ?? null, ...(key === 'campus' ? ['building'] : [])), { replace: true });
  const clearFilters = () => {
    setTyped('');
    setAddress(withParam('search', null, 'show', ...Object.keys(filters)), { replace: true });
  };

  const columnIds = [...config.columns, ...(config.hidden ?? [])];
  const columns = columnIds.filter((id) => !hidden.has(id)).map((id) => {
    if (!assigns || (id !== 'priority' && id !== 'technician')) return COLUMNS[id];
    return {
      ...COLUMNS[id],
      cell: (t: Ticket) => {
        // A job a bulk action could not change names who holds it instead.
        if (id === 'technician' && tinted.get(t.id) === false) return <Bad>{t.assigned_to?.full_name}</Bad>;
        if (!isLive(t)) return COLUMNS[id].cell(t);
        return id === 'priority' ? <PrioritySelect ticket={t} /> : <AssigneeSelect ticket={t} onResult={onAssigned} />;
      },
    };
  });
  /** Assigned from its own row: it may leave this list, so it is no longer ticked; the rest stay so. */
  function onAssigned(next: BulkResult) {
    show(next);
    tick(tickets.filter((t) => next.jobs.some((j) => j.id === t.id)), false);
  }

  const groups = groupRows(tickets, groupBy);
  const cards = useCards(groups.flatMap((g) => g.card ?? []));
  const sorted = { field: ordering.replace('-', ''), down: ordering.startsWith('-') };
  const sortedBy = columns.find((c) => c.sort === sorted.field);
  const filtered = tab !== tabs[0] || Object.keys(filters).length > 0 || !!search;

  const searchBox = <SearchBox id={PAGE_SEARCH_ID} label="Search tickets" placeholder="Search tickets" value={typed} onChange={setTyped} />;

  return (
    <>
      <PageTabs beside={<>{!overseen && <span className="max-sm:order-last max-sm:basis-full">{searchBox}</span>}{action}</>}>
        <TabBar label="Show" panelId={PANEL_ID} active={tab.key} onSelect={(key) => put('show', key === tabs[0].key ? undefined : key)}
          tabs={tabs.map((t, i) => ({ key: t.key, label: t.label, count: counts[i]?.data ?? undefined }))} />
      </PageTabs>
      <div id={PANEL_ID} role="tabpanel" aria-labelledby={`${PANEL_ID}-tab-${tab.key}`} className="px-4 pb-7 max-sm:px-3">
        {ticked.size > 0 ? (
          <div className="py-2.5"><BulkBar jobs={[...ticked.values()]} onClear={clearTicks} onResult={(next) => { show(next); clearTicks(); }} /></div>
        ) : overseen ? (
          <div className="flex min-h-15.5 flex-wrap items-center gap-2.5 py-2.5">
            <TableFilters ids={overseen} filters={filters} onChange={put} />
            <span className="ml-auto max-sm:ml-0 max-sm:basis-full">{searchBox}</span>
            <GroupMenu value={groupBy} onChange={setGroupBy} />
            <ColumnsMenu columns={columnIds} hidden={hidden} onToggle={(id) => setHidden((ids) => flip(ids, id))} />
          </div>
        ) : <div className="h-4 max-sm:h-3" />}

        <div className="overflow-hidden rounded-sm border border-card-border bg-card">
          {failed ? (
            <LoadFailed title="Could not load tickets" retry={retry} />
          ) : loading ? <SkeletonRows label="Loading tickets…" /> : (
            <>
              <RowTable label="Tickets" look="tickets" columns={columns} rows={tickets} rowKey={(t) => t.id}
                groups={groups.map((g) => {
                  const live = g.jobs.filter(isLive);
                  return {
                    key: g.key, rows: g.jobs, folded: folded.has(g.key),
                    heading: g.name && (
                      <GroupHeader group={g} card={g.card ? cards.get(g.card) : undefined} withCampus={!!overseen?.includes('campus')}
                        open={!folded.has(g.key)} onToggle={() => setFolded((keys) => flip(keys, g.key))}
                        ticked={assigns && live.length > 0 ? stateOf(live) : undefined} onTick={(on) => tick(live, on)} />
                    ),
                  };
                })}
                onOpen={onOpen && ((t) => onOpen(t, tickets.map((x) => x.id)))} current={Number(address.get('job')) || null}
                sort={sortedBy ? { header: sortedBy.header, down: sorted.down } : null}
                onSort={({ header, down }) => setOrdering(`${down ? '-' : ''}${String(columns.find((c) => c.header === header)?.sort)}`)}
                ticks={assigns ? { has: (t) => ticked.has(t.id), can: isLive, set: tick, name: (t) => t.ticket_no } : undefined}
                rowClass={(t) => {
                  const flash = tinted.get(t.id);
                  if (flash !== undefined) return flash ? 'bg-row-done' : 'bg-row-failed';
                  const level = overseen && escalatedTo(t);
                  return level && !ticked.has(t.id) ? ESCALATED_ROW[level] : undefined;
                }} />
              {tickets.length === 0 && (
                <p className="border-t border-divider px-4 py-5.5 text-center text-sm text-text-muted">
                  {filtered ? <>Nothing matches. <button type="button" className="font-semibold text-link hover:underline" onClick={clearFilters}>Clear filters</button></> : empty}
                </p>
              )}
              <Pager total={totalTickets} noun="ticket" page={page} onPage={setPage} />
            </>
          )}
        </div>
        {view === 'campusTickets' && !canAssign && <p className="px-1 pt-3 text-xs text-text-muted">Read only. You see every campus; the section heads assign and act.</p>}
      </div>
      {result && <ResultToast result={result} onRetried={retried} onUndone={undone} onDone={dismiss} />}
    </>
  );
}
