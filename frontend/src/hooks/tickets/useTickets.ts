// Reading lists of tickets: the feed itself, the ratings on it, and the option
// lists its filters are built from. All three come off `lib/api/tickets`, and
// every ticket table uses at least two of them.

import { useQuery } from '@tanstack/react-query';
import {
  getTickets,
  getFeedback,
  getFeedbackSummary,
  type FeedbackWindow,
  getTicketFilterOptions,
  type TicketFeedbackRow,
  type TicketFilterOption,
  type PendingReasonOption,
} from '@/lib/api/tickets';
import type { Ticket, TicketsParams } from '@/types';

/** One empty list for every load, so a table handed it does not see new rows on each render. */
const NO_TICKETS: Ticket[] = [];

interface UseTicketsResult {
  tickets: Ticket[];
  totalTickets: number;
  loading: boolean;
  refetch: () => void;
}

/** The ticket feed for the caller's scope. `params` narrow it; they never widen
 *  it, because the queryset is already role-scoped server-side. */
export const useTickets = (params?: TicketsParams, skip = false): UseTicketsResult => {
  const { data, isLoading, refetch } = useQuery({
    queryKey: ['tickets', params],
    queryFn: () => getTickets(params),
    enabled: !skip,
    staleTime: 0,
    placeholderData: (prev) => prev,
  });

  return {
    tickets: data?.results ?? NO_TICKETS,
    totalTickets: data?.count ?? 0,
    loading: isLoading,
    refetch,
  };
};

/** The window's newest ratings, one page of them; `stars` narrows to those stars. Scope comes from the server. */
export const useLatestRatings = (window: FeedbackWindow, stars: number[] | null) => {
  const { data, isLoading, error } = useQuery({
    queryKey: ['tickets', 'feedback', window.date_from, window.date_to, stars?.join(',') ?? ''],
    queryFn: () => getFeedback(window, stars),
    staleTime: 60 * 1000,
  });
  return { ratings: (data?.results ?? []) as TicketFeedbackRow[], loading: isLoading, error: error as Error | null };
};

/** The window's figures, over every rating in it. */
export const useFeedbackSummary = (window: FeedbackWindow) => {
  const { data, isLoading, error } = useQuery({
    queryKey: ['tickets', 'feedback', 'summary', window.date_from, window.date_to],
    queryFn: () => getFeedbackSummary(window),
    staleTime: 60 * 1000,
  });
  return { summary: data ?? null, loading: isLoading, error: error as Error | null };
};

/** The option lists for the tickets-table filters, scoped server-side — so a
 *  dropdown can never offer an id whose tickets the caller would be refused. */
export function useTicketFilterOptions(enabled = true) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['ticket-filter-options'],
    queryFn: getTicketFilterOptions,
    enabled,
    staleTime: 2 * 60 * 1000,
  });

  return {
    trades: (data?.trades ?? []) as TicketFilterOption[],
    technicians: (data?.technicians ?? []) as TicketFilterOption[],
    requesters: (data?.requesters ?? []) as TicketFilterOption[],
    pendingReasons: (data?.pending_reasons ?? []) as PendingReasonOption[],
    loading: isLoading,
    error: error as Error | null,
  };
}
