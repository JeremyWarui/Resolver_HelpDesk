import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Filter, Info, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FilterPills } from '@/components/shared/data/FilterPills';
import { SearchBox } from '@/components/shared/data/SearchBox';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { BulkBar } from '@/components/shared/data/BulkBar';
import { ResultToast } from '@/components/shared/data/ResultToast';
import { useTickets, useTicketFilterOptions } from '@/hooks/tickets/useTickets';
import { useCardTotals } from '@/hooks/tickets/useCardTotals';
import { useIsPhone } from '@/hooks/useIsPhone';
import { JobList } from '@/components/shared/data/JobList';
import { cardNote, groupByCard, type Group } from '@/components/shared/data/groups';
import { dayMonth } from '@/utils/date';
import { useCatalog } from '@/hooks/useCatalogue';
import { useCampuses } from '@/hooks/useOrganizations';
import { usePermissions, useRole } from '@/lib/auth/permissions';
import { getTickets } from '@/lib/api/tickets';
import { cn } from '@/lib/utils';
import { COLUMNS, VIEWS, seesPriority, type ColumnId, type TicketActions, type TicketView, type ViewConfig } from '@/constants/ticketColumns';
import type { BulkResult, CardTotals, Ticket, TicketsParams } from '@/types';

const PAGE_SIZE = 20;
const SELECT_TRACK = '28px';
/** How long a row stays tinted after a bulk action changed it, or failed to. */
const FLASH_MS = 5000;

interface DataTableProps {
  view: TicketView;
  /** Pinned on top of the view's own, e.g. the technician's own id. */
  params?: Partial<TicketsParams>;
  /** Waits, e.g. until the signed-in user's id is known. */
  skip?: boolean;
  /** Opens a row; a role that opens no ticket passes none. */
  onOpen?: (ticket: Ticket) => void;
  actions?: TicketActions;
  /** What an empty list says when no filter is narrowing it. */
  empty: { title: string; body: string; action?: ReactNode };
  /** A bulk result already on screen, for the R6 design page. */
  initialResult?: BulkResult;
  /** Opens a whole job card, from a card group cut short on the reader's own list. */
  onCard?: (cardNo: string) => void;
}

/** Rows a card shows on the reader's own list before Show all. */
const OWN_ROWS = 3;

/**
 * Every ticket list: the page's view from `VIEWS`, its chips, trade, grouping
 * and columns, paged, sorted and searched on the server. A role that can
 * assign ticks rows and acts on them from the bulk bar.
 */
export function DataTable({ view, params, skip = false, onOpen, actions = {}, empty, initialResult, onCard }: DataTableProps) {
  'use no memo';
  const config = VIEWS[view];
  const role = useRole();
  const { canAssignTicket } = usePermissions();
  const phoneList = useIsPhone() && !!config.phoneList;
  const selects = config.bulk === 'assign' ? canAssignTicket : config.bulk === 'work' && role === 'technician';

  const [urlParams, setUrlParams] = useSearchParams();
  const search = urlParams.get('search') ?? '';
  // The job open in the side panel, marked in the list.
  const current = Number(urlParams.get('job')) || null;
  const firstChip = config.chips[0]?.key ?? 'all';
  // `?show=<chip>` opens the table on that chip, as a link from another page does.
  const [chip, setChip] = useState(() => config.chips.find((c) => c.key === urlParams.get('show'))?.key ?? firstChip);
  const [trade, setTrade] = useState<number | null>(null);
  const [campus, setCampus] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const [ordering, setOrdering] = useState<string | undefined>(undefined);
  const [grouped, setGrouped] = useState(!!config.groups);
  // Groups the reader folded or unfolded; a card all rated on the reader's own list starts folded.
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<ColumnId>>(() => new Set([
    ...(config.hidden ?? []),
    ...(config.columns.includes('priority') && !seesPriority(role) ? ['priority' as const] : []),
    // Every row is one person's, so who has it says nothing.
    ...(params?.assigned_to ? ['technician' as const] : []),
  ]));
  const [selected, setSelected] = useState<Map<number, Ticket>>(new Map());
  const [result, setResult] = useState<BulkResult | null>(initialResult ?? null);
  const [flash, setFlash] = useState<Map<number, boolean>>(() => new Map(initialResult?.jobs.map((j) => [j.id, j.ok])));

  // Any change to what is listed starts again at page 1, with nothing ticked.
  const [listedBy, setListedBy] = useState(search);
  if (listedBy !== search) {
    setListedBy(search);
    setPage(0);
    setSelected(new Map());
  }
  const relist = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(0); setSelected(new Map()); };

  const base: Partial<TicketsParams> = {
    ...config.params, ...params,
    ...(trade ? { trade } : {}),
    ...(campus ? { campus } : {}),
    ...(search ? { search } : {}),
  };
  const chipParams = config.chips.find((c) => c.key === chip)?.params ?? {};
  const { tickets, totalTickets, loading } = useTickets(
    { ...base, ...chipParams, ordering, page: page + 1, page_size: PAGE_SIZE },
    skip,
  );

  const counts = useQueries({
    queries: config.chips.map((c) => ({
      queryKey: ['tickets', 'count', base, c.key],
      queryFn: () => getTickets({ ...base, ...c.params, page_size: 1 }).then((r) => r.count),
      enabled: !skip,
    })),
  });

  const shown = [...config.columns, ...(config.hidden ?? [])].filter((id) => !hidden.has(id));
  const tracks = [...(selects ? [SELECT_TRACK] : []), ...shown.map((id) => COLUMNS[id].track)];
  // Fixed tracks set the narrowest the grid can be, with 100px for each fractional one; past that it scrolls.
  const minWidth = tracks.reduce((sum, t) => sum + (t.endsWith('px') ? parseInt(t, 10) : 100), 28 + (tracks.length - 1) * 12);
  const grid = { gridTemplateColumns: tracks.join(' '), minWidth };

  const table = useReactTable({
    data: tickets,
    columns: shown.map((id) => COLUMNS[id]),
    getCoreRowModel: getCoreRowModel(),
    getRowId: (t) => String(t.id),
    // The server sorts and pages, so the table never resets a page index of its own.
    manualSorting: true,
    manualPagination: true,
    meta: { actions, flash },
  });
  const rowsById = new Map(table.getRowModel().rows.map((r) => [r.original.id, r]));

  const groups = useMemo(() => groupByCard(tickets, grouped), [tickets, grouped]);
  const totals = useCardTotals(groups.filter((g) => g.card).map((g) => g.card!), config.params?.mine === 1);

  const foldsAlone = (g: Group) => {
    const t = g.card ? totals.get(g.card) : undefined;
    return config.groups === 'own' && !!t && t.rated === t.jobs;
  };
  const isFolded = (g: Group) => toggled.has(g.key) !== foldsAlone(g);
  const [typed, setTyped] = useState(search);
  const [searchedFor, setSearchedFor] = useState(search);
  if (searchedFor !== search) {
    setSearchedFor(search);
    setTyped(search);
  }
  useEffect(() => {
    if (typed === search) return;
    const id = setTimeout(() => setUrlParams((p) => {
      if (typed.trim()) p.set('search', typed.trim());
      else p.delete('search');
      return p;
    }, { replace: true }), 300);
    return () => clearTimeout(id);
  }, [typed, search, setUrlParams]);

  const filtered = chip !== firstChip || trade != null || campus != null || !!search;
  const clearFilters = () => {
    relist(setChip)(firstChip);
    setTrade(null);
    setCampus(null);
    if (search) setUrlParams((p) => { p.delete('search'); return p; });
  };

  const tick = (jobs: Ticket[], on: boolean) => setSelected((prev) => {
    const next = new Map(prev);
    for (const t of jobs) {
      if (on) next.set(t.id, t);
      else next.delete(t.id);
    }
    return next;
  });
  const tickState = (jobs: Ticket[]): boolean | 'indeterminate' => {
    const n = jobs.filter((t) => selected.has(t.id)).length;
    return n === 0 ? false : n === jobs.length ? true : 'indeterminate';
  };

  const clearResult = useCallback(() => setResult(null), []);
  const onResult = (r: BulkResult) => {
    setResult(r);
    setSelected(new Map());
    setFlash(new Map(r.jobs.map((j) => [j.id, j.ok])));
    setTimeout(() => setFlash(new Map()), FLASH_MS);
  };

  const row = (ticket: Ticket) => {
    const r = rowsById.get(ticket.id);
    if (!r) return null;
    const ticked = selected.has(ticket.id);
    const flashed = flash.get(ticket.id);
    return (
      <div
        key={ticket.id}
        role="row"
        data-job
        aria-selected={selects ? ticked : undefined}
        aria-current={ticket.id === current || undefined}
        tabIndex={onOpen ? 0 : undefined}
        onClick={onOpen ? () => onOpen(ticket) : undefined}
        onKeyDown={onOpen ? (e) => { if (e.key === 'Enter') onOpen(ticket); } : undefined}
        style={grid}
        className={cn(
          // The line sits above the row's 44px, as the kit draws it.
          'box-content grid h-11 items-center gap-3 border-t border-divider px-3.5 text-ui',
          onOpen && 'cursor-pointer hover:bg-row-group focus-visible:bg-row-group focus-visible:outline-none',
          ticked && 'bg-row-selected hover:bg-row-selected',
          flashed === true && 'bg-row-done',
          flashed === false && 'bg-row-failed',
          !ticked && flashed == null && config.tint?.(ticket),
          ticket.id === current && 'bg-row-selected shadow-current hover:bg-row-selected',
        )}
      >
        {selects && (
          <span role="cell" onClick={(e) => e.stopPropagation()}>
            <Checkbox checked={ticked} onCheckedChange={(on) => tick([ticket], on === true)} aria-label={`Select ${ticket.ticket_no}`} />
          </span>
        )}
        {r.getVisibleCells().map((cell) => (
          <span key={cell.id} role="cell" className="min-w-0">{flexRender(cell.column.columnDef.cell, cell.getContext())}</span>
        ))}
      </div>
    );
  };

  const pages = Math.ceil(totalTickets / PAGE_SIZE);

  return (
    <div className="flex flex-col gap-3.5">
      {!config.bare && <div className={cn('flex items-center gap-2', phoneList ? 'flex-nowrap' : 'flex-wrap')}>
        {config.chips.length > 0 && (
          <FilterPills
            pills={config.chips.map((c, i) => ({ key: c.key, label: c.label, count: counts[i]?.data ?? undefined }))}
            active={chip}
            onChange={relist(setChip)}
            className={cn(phoneList && '-mx-3 flex-nowrap overflow-x-auto px-3 [scrollbar-width:none]')}
          />
        )}
        {search && !config.search && (
          <button
            type="button"
            onClick={() => setUrlParams((p) => { p.delete('search'); return p; })}
            className="inline-flex h-7.5 items-center gap-1.5 rounded-full border border-chip-border bg-page px-3 text-ui font-semibold text-text-body hover:bg-subtle"
            aria-label={`Clear the search for ${search}`}
          >
            “{search}” <X className="size-3.5" aria-hidden />
          </button>
        )}
        <span className="flex-1" />
        {config.search && !phoneList && <SearchBox label="Search tickets" placeholder={config.search} value={typed} onChange={setTyped} />}
        {!phoneList && !config.search && <>
        {config.campusFilter && <CampusFilter value={campus} onChange={relist(setCampus)} />}
        {config.tradeFilter && <TradeFilter value={trade} onChange={relist(setTrade)} />}
        {config.groups && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">Group: {grouped ? 'Job card' : 'None'} <ChevronDown /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup value={grouped ? 'card' : 'none'} onValueChange={(v) => setGrouped(v === 'card')}>
                <DropdownMenuRadioItem value="card">Job card</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="none">None</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" aria-label="Columns"><Filter /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {[...config.columns, ...(config.hidden ?? [])].filter((id) => id !== 'job' && typeof COLUMNS[id].header === 'string').map((id) => (
              <DropdownMenuCheckboxItem
                key={id}
                checked={!hidden.has(id)}
                onCheckedChange={(on) => setHidden((prev) => {
                  const next = new Set(prev);
                  if (on) next.delete(id);
                  else next.add(id);
                  return next;
                })}
              >
                {COLUMNS[id].header as string}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        </>}
      </div>}

      {phoneList && !loading && tickets.length > 0 ? (
        <JobList
          groups={groups}
          totals={totals}
          note={config.groups === 'handover'}
          selected={selects ? selected : undefined}
          onTick={tick}
          onOpen={onOpen}
        />
      ) : (
      <div className="overflow-x-auto rounded-lg border border-card-border bg-card">
        <div role="table" aria-label="Tickets" aria-rowcount={totalTickets}>
          <div role="rowgroup">
            <div role="row" style={grid} className="grid h-9.5 items-center gap-3 px-3.5 text-xs font-medium text-text-muted">
              {selects && (
                <span role="columnheader">
                  <Checkbox checked={tickState(tickets)} onCheckedChange={(on) => tick(tickets, on === true)} aria-label="Select all" disabled={!tickets.length} />
                </span>
              )}
              {shown.map((id) => <HeaderCell key={id} id={id} ordering={ordering} onSort={relist(setOrdering)} />)}
            </div>
          </div>
          {loading ? (
            <SkeletonRows label="Loading jobs…" className="border-t border-divider" />
          ) : tickets.length === 0 ? (
            <div className="border-t border-divider">
              {filtered ? (
                <EmptyState kind="no-match" title="No jobs match" body="Nothing here for these filters. Try another." action={<Button variant="outline" onClick={clearFilters}>Clear filters</Button>} />
              ) : (
                <EmptyState kind="empty" title={empty.title} body={empty.body} action={empty.action} />
              )}
            </div>
          ) : groups.map((g) => (
            <div role="rowgroup" key={g.card ?? 'single'}>
              {g.header && (
                <GroupHeader
                  group={g}
                  mode={config.groups ?? 'counts'}
                  totals={g.card ? totals.get(g.card) : undefined}
                  tradeName={trade != null ? g.jobs[0]?.trade?.name : undefined}
                  open={!isFolded(g)}
                  onToggle={() => setToggled((prev) => {
                    const next = new Set(prev);
                    if (next.has(g.key)) next.delete(g.key);
                    else next.add(g.key);
                    return next;
                  })}
                  ticked={selects ? tickState(g.jobs) : undefined}
                  onTick={(on) => tick(g.jobs, on)}
                />
              )}
              {!isFolded(g) && (config.groups === 'own' && g.card ? g.jobs.slice(0, OWN_ROWS) : g.jobs).map(row)}
              {!isFolded(g) && config.groups === 'own' && g.card && (totals.get(g.card)?.jobs ?? g.jobs.length) > OWN_ROWS && onCard && (
                <div className="border-t border-divider px-3.5 py-2">
                  <button type="button" onClick={() => onCard(g.card!)} className="text-detail font-semibold text-link">
                    Show all {totals.get(g.card)?.jobs ?? g.jobs.length} jobs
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

      {pages > 1 && (
        <div className="flex items-center justify-between gap-3 text-ui text-text-muted">
          <span className="tabular-nums">{totalTickets} jobs</span>
          <span className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setPage(page - 1)} disabled={page === 0}>Previous</Button>
            <span className="font-semibold text-text">Page {page + 1} of {pages}</span>
            <Button variant="outline" size="sm" onClick={() => setPage(page + 1)} disabled={page + 1 >= pages}>Next</Button>
          </span>
        </div>
      )}

      {selected.size > 0 && config.bulk && <BulkBar mode={config.bulk} jobs={[...selected.values()]} onClear={() => setSelected(new Map())} onResult={onResult} />}
      {result && selected.size === 0 && (
        <ResultToast result={result} onResult={onResult} onDone={clearResult} />
      )}
    </div>
  );
}

function GroupHeader({ group, mode, totals, tradeName, open, onToggle, ticked, onTick }: {
  group: Group;
  /** What the line says: the card's size, the requester and the HOS's handover note, the requester and the campus, or for the reader's own cards the size alone. */
  mode: NonNullable<ViewConfig['groups']>;
  totals?: CardTotals;
  /** The trade the table is narrowed to, which the header says it is showing. */
  tradeName?: string;
  open: boolean;
  onToggle: () => void;
  ticked?: boolean | 'indeterminate';
  onTick: (on: boolean) => void;
}) {
  const name = group.card ?? 'Single tickets';
  const n = group.jobs.length;
  const jobs = (count: number) => `${count} job${count === 1 ? '' : 's'}`;
  const campuses = new Set(group.jobs.map((t) => t.requester_campus?.name)).size;
  // Across every campus the tickets raised alone are counted where they stand, on this page.
  const progress = totals ?? ((mode === 'campus' || mode === 'own') && !group.card
    ? { done: group.jobs.filter((t) => t.status === 'resolved' || t.status === 'closed').length, jobs: n }
    : undefined);
  const meta = group.card && mode === 'handover'
    ? cardNote(group, totals)
    : mode === 'campus'
    ? (group.card
      ? [totals?.requester, group.jobs[0]?.requester_campus?.name, jobs(totals?.jobs ?? n)]
      : [`${campuses} campus${campuses === 1 ? '' : 'es'}`, jobs(n)]).filter(Boolean).join(' · ')
    : mode === 'own'
    ? (group.card
      ? [
          totals && `Raised ${dayMonth(totals.raised)}`,
          jobs(totals?.jobs ?? n),
          totals && totals.facilities > 1 ? `${totals.facilities} facilities` : null,
          totals && totals.rated === totals.jobs ? 'all rated' : null,
        ].filter(Boolean).join(' · ')
      : `${n} ticket${n === 1 ? '' : 's'}`)
    : group.card
    ? [
        totals?.requester,
        [
          totals ? `${totals.jobs} job${totals.jobs === 1 ? '' : 's'}` : `${n} job${n === 1 ? '' : 's'}`,
          totals && totals.facilities > 1 ? `${totals.facilities} facilities` : null,
          totals?.trades.length === 1 ? totals.trades[0] : totals && tradeName && totals.jobs > n ? `showing ${n} ${tradeName}` : null,
        ].filter(Boolean).join(' · '),
      ].filter(Boolean).join(' · ')
    : `${n} job${n === 1 ? '' : 's'}`;
  return (
    <div role="row" data-group className="box-content flex h-10 items-center gap-3 border-t border-card-border bg-row-group px-3.5 text-ui">
      <span role="cell" className="flex min-w-0 flex-1 items-center gap-3">
        {ticked !== undefined && (
          <Checkbox
            checked={ticked}
            onCheckedChange={(on) => onTick(on === true)}
            aria-label={`Select all on ${name}`}
          />
        )}
        <button type="button" onClick={onToggle} aria-expanded={open} aria-label={open ? `Collapse ${name}` : `Expand ${name}`} className="text-text-muted">
          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        </button>
        <span className="font-semibold">{name}</span>
        <span className="truncate text-text-muted">{meta}</span>
        {progress && (
          <span className="ml-auto flex shrink-0 items-center gap-2">
            <span className="text-xs tabular-nums text-text-muted">{progress.done}/{progress.jobs} done</span>
            <span className="h-1 w-22.5 overflow-hidden rounded-full bg-chip-border" aria-hidden>
              <span className="block h-full bg-tone-green" style={{ width: `${(progress.done / progress.jobs) * 100}%` }} />
            </span>
          </span>
        )}
      </span>
    </div>
  );
}

function HeaderCell({ id, ordering, onSort }: { id: ColumnId; ordering?: string; onSort: (o: string | undefined) => void }) {
  const col = COLUMNS[id];
  const header = typeof col.header === 'string' ? col.header : flexRender(col.header, {} as never);
  if (!col.sortField) return <span role="columnheader" className="min-w-0 truncate">{header}</span>;
  const field = col.sortField;
  const reversed = field.startsWith('-') ? field.slice(1) : `-${field}`;
  const state = ordering === field ? 'ascending' : ordering === reversed ? 'descending' : 'none';
  return (
    <span role="columnheader" aria-sort={state} className="min-w-0">
      <button
        type="button"
        onClick={() => onSort(state === 'ascending' ? reversed : state === 'descending' ? undefined : field)}
        className="inline-flex items-center gap-1 hover:text-text"
      >
        {header}
        {state === 'ascending' && <ArrowUp className="size-3" aria-hidden />}
        {state === 'descending' && <ArrowDown className="size-3" aria-hidden />}
      </button>
    </span>
  );
}

/** The trade dropdown: options from the caller's own rows, so none leads to a trade they are refused. */
function TradeFilter({ value, onChange }: { value: number | null; onChange: (id: number | null) => void }) {
  const { trades } = useTicketFilterOptions();
  const catalog = useCatalog().data ?? [];
  const codeOf = (name: string) => catalog.find((t) => t.name === name)?.code;
  const current = trades.find((t) => t.id === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" aria-label={`Trade: ${current?.name ?? 'all trades'}`}>
          {current ? <TradeBadge code={codeOf(current.name)} name={current.name} /> : 'All trades'}
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={String(value ?? 'all')} onValueChange={(v) => onChange(v === 'all' ? null : Number(v))}>
          <DropdownMenuRadioItem value="all">All trades</DropdownMenuRadioItem>
          {trades.map((t) => (
            <DropdownMenuRadioItem key={t.id} value={String(t.id)}>
              <TradeBadge code={codeOf(t.name)} name={t.name} />
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The campus dropdown, for a role that reads every campus. */
function CampusFilter({ value, onChange }: { value: number | null; onChange: (id: number | null) => void }) {
  const { campuses } = useCampuses();
  const current = campuses.find((c) => c.id === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" aria-label={`Campus: ${current?.name ?? 'all campuses'}`}>
          {current?.name ?? 'All campuses'}
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={String(value ?? 'all')} onValueChange={(v) => onChange(v === 'all' ? null : Number(v))}>
          <DropdownMenuRadioItem value="all">All campuses</DropdownMenuRadioItem>
          {campuses.map((c) => <DropdownMenuRadioItem key={c.id} value={String(c.id)}>{c.name}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

