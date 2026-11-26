import { useState, useMemo, useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTickets } from './useTickets';
import { useTicketFilterOptions } from '@/hooks/tickets/useTickets';
import type { Ticket, TicketsParams } from '@/types';
import type { TablePagination } from '@/components/shared/ticket/TicketTable';
import { ALL_TICKET_STATUSES } from '@/constants/tickets';

interface UseTicketTableConfig {
  currentUserId?: number;
  defaultStatusFilter?: string;
  defaultPageSize?: number;
  skipUntilUserId?: boolean;
  /** Server params pinned for the page's purpose (e.g. assigned_to on the
   *  All My Jobs tab) — applied last, not clearable via filter UI. */
  fixedParams?: Partial<TicketsParams>;
}

export interface UseTicketTableResult {
  /** Back to the first page, for a caller whose own filter just changed. */
  setPageIndex: (index: number) => void;

  // Filter State
  statusFilter: string;
  tradeFilter: number | null;
  technicianFilter: number | null;
  userFilter: number | null;
  setStatusFilter: (status: string) => void;
  setTradeFilter: (trade: number | null) => void;
  setTechnicianFilter: (technician: number | null) => void;
  setUserFilter: (user: number | null) => void;
  setOverdueFilter: (overdue: boolean) => void;

  /** The search the server is filtering by: the box's text, once typing pauses. */
  search: string;

  /** Which row is highlighted. */
  selectedTicket: Ticket | null;

  // Data
  tickets: Ticket[];
  /** Trades in the caller's scope — the ticket-table filter's options. */
  trades: Array<{ id: number; name: string }>;

  loading: boolean;

  // Actions
  handleViewTicket: (ticket: Ticket) => void;

  pagination: TablePagination;

  // Constants
  allStatuses: string[];
}

const SEARCH_DELAY_MS = 300;

export const useTicketTable = (config: UseTicketTableConfig): UseTicketTableResult => {
  const {
    currentUserId,
    defaultStatusFilter = 'all',
    defaultPageSize = 10,
    skipUntilUserId = false,
    fixedParams,
  } = config;

  // ==================== STATE ====================
  const [pageSize, setPageSizeRaw] = useState(defaultPageSize);

  // 0-based page index (react-table convention); sent to the API as page = pageIndex + 1.
  // /tickets/ is page-number paged: its order, -updated_at, changes under the reader.
  const [pageIndex, setPageIndexRaw] = useState(0);

  // Filter state. These are server params — they narrow an already
  // role-scoped queryset, they do not widen it, so an id outside the caller's
  // scope simply matches nothing.
  const [statusFilter, setStatusFilterRaw] = useState<string>(defaultStatusFilter);
  const [tradeFilter, setTradeFilterRaw] = useState<number | null>(null);
  const [technicianFilter, setTechnicianFilterRaw] = useState<number | null>(null);
  const [userFilter, setUserFilterRaw] = useState<number | null>(null);
  const [overdueFilter, setOverdueFilterRaw] = useState<boolean>(false);

  // Search and sort run on the server too, so they cover every page.
  // The box's text is sent once typing pauses, not on every key. A `?search=`
  // in the address, which the top bar's search sets, fills the box and applies at once.
  const urlSearch = useSearchParams()[0].get('search') ?? '';
  const [searchInput, setSearchInput] = useState(urlSearch);
  const [search, setSearch] = useState(urlSearch);
  const [prevUrlSearch, setPrevUrlSearch] = useState(urlSearch);
  if (prevUrlSearch !== urlSearch) {
    setPrevUrlSearch(urlSearch);
    setSearchInput(urlSearch);
    setSearch(urlSearch);
    setPageIndexRaw(0);
  }
  const [ordering, setOrderingRaw] = useState<string | undefined>(undefined);

  // Any server-side filter change must restart pagination at page 1.
  const resetToFirstPage = useCallback(() => {
    setPageIndexRaw(0);
  }, []);

  const setStatusFilter = useCallback((status: string) => {
    setStatusFilterRaw(status);
    resetToFirstPage();
  }, [resetToFirstPage]);

  const setTradeFilter = useCallback((trade: number | null) => {
    setTradeFilterRaw(trade);
    resetToFirstPage();
  }, [resetToFirstPage]);

  const setTechnicianFilter = useCallback((technician: number | null) => {
    setTechnicianFilterRaw(technician);
    resetToFirstPage();
  }, [resetToFirstPage]);

  const setUserFilter = useCallback((user: number | null) => {
    setUserFilterRaw(user);
    resetToFirstPage();
  }, [resetToFirstPage]);

  const setOverdueFilter = useCallback((overdue: boolean) => {
    setOverdueFilterRaw(overdue);
    resetToFirstPage();
  }, [resetToFirstPage]);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === search) return;
    const timer = setTimeout(() => {
      setSearch(trimmed);
      resetToFirstPage();
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchInput, search, resetToFirstPage]);

  const setOrdering = useCallback((next: string | undefined) => {
    setOrderingRaw(next);
    resetToFirstPage();
  }, [resetToFirstPage]);

  // Which row is highlighted, read back as DataTable's `selectedRowId`.
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);

  // ==================== DATA FETCHING ====================
  const ticketParams = useMemo((): TicketsParams => ({
    page: pageIndex + 1,
    page_size: pageSize,
    ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
    ...(tradeFilter ? { trade: tradeFilter } : {}),
    ...(technicianFilter ? { assigned_to: technicianFilter } : {}),
    ...(userFilter ? { raised_by: userFilter } : {}),
    // Server-side, like every other filter here: the table is paginated, so a
    // client-side filter would only see the page it holds.
    ...(overdueFilter ? { overdue: '1' as const } : {}),
    ...(search ? { search } : {}),
    ...(ordering ? { ordering } : {}),
    ...(fixedParams ?? {}),
  }), [pageIndex, pageSize, statusFilter, tradeFilter, technicianFilter, userFilter, overdueFilter, search, ordering, fixedParams]);

  const { tickets, totalTickets, loading } = useTickets(
    ticketParams,
    skipUntilUserId && currentUserId === undefined,
  );

  const { trades } = useTicketFilterOptions();

  // ==================== HANDLERS ====================
  const handleViewTicket = useCallback((ticket: Ticket) => {
    setSelectedTicket(ticket);
  }, []);

  const setPageIndex = useCallback((index: number) => {
    setPageIndexRaw(index);
  }, []);

  // Resizing restarts the listing: page 4 of 10-row pages is off the end of
  // the same list cut into 50s.
  const setPageSize = useCallback((size: number) => {
    setPageSizeRaw(size);
    setPageIndexRaw(0);
  }, []);

  // ==================== RETURN ====================
  return {
    setPageIndex,

    statusFilter,
    tradeFilter,
    technicianFilter,
    userFilter,
    setStatusFilter,
    setTradeFilter,
    setTechnicianFilter,
    setUserFilter,
    setOverdueFilter,

    search,

    selectedTicket,

    tickets,
    trades,
    loading,

    handleViewTicket,

    /** What `TicketTable` takes as its `pagination` prop. */
    pagination: {
      total: totalTickets,
      pageIndex,
      pageSize,
      onPageChange: setPageIndex,
      onPageSizeChange: setPageSize,
      search: searchInput,
      onSearchChange: setSearchInput,
      onOrderingChange: setOrdering,
    },

    allStatuses: ALL_TICKET_STATUSES,
  };
};
