// Reading lists: tickets, ratings, and the options the table's filters offer.

import { useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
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

/** The same empty list every time, so a loading table does not see new rows on each render. */
const NO_TICKETS: Ticket[] = [];

interface UseTicketsResult {
  tickets: Ticket[];
  totalTickets: number;
  loading: boolean;
  /** The load failed and there is nothing older to show. */
  failed: boolean;
  retry: () => void;
  /** The server has no such page: its last job has moved on. */
  pageGone: boolean;
}

/** A page of the tickets the viewer can see, narrowed by `params`. */
export const useTickets = (params?: TicketsParams, enabled = true): UseTicketsResult => {
  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['tickets', params],
    queryFn: () => getTickets(params),
    enabled,
    staleTime: 0,
    placeholderData: (prev) => prev,
  });

  return {
    tickets: data?.results ?? NO_TICKETS,
    totalTickets: data?.count ?? 0,
    loading: isLoading,
    failed: error != null && !data,
    retry: refetch,
    pageGone: !isFetching && isAxiosError(error) && error.response?.status === 404,
  };
};

/** The window's newest ratings, one page of them; `stars` narrows to those stars, `commented` to those with a comment. Scope comes from the server. */
export const useLatestRatings = (window: FeedbackWindow, stars: number[] | null, commented = false) => {
  const { data, isLoading } = useQuery({
    queryKey: ['tickets', 'feedback', window.date_from, window.date_to, stars?.join(',') ?? '', commented],
    queryFn: () => getFeedback(window, stars, commented),
    staleTime: 60 * 1000,
  });
  return { ratings: (data?.results ?? []) as TicketFeedbackRow[], loading: isLoading };
};

/** The window's figures, over every rating in it. */
export const useFeedbackSummary = (window: FeedbackWindow) => {
  const { data, isLoading } = useQuery({
    queryKey: ['tickets', 'feedback', 'summary', window.date_from, window.date_to],
    queryFn: () => getFeedbackSummary(window),
    staleTime: 60 * 1000,
  });
  return { summary: data ?? null, loading: isLoading };
};

/** The trades the viewer's tickets are in, and the reasons a job can be put on hold. */
export function useTicketFilterOptions(enabled = true) {
  const { data } = useQuery({
    queryKey: ['ticket-filter-options'],
    queryFn: getTicketFilterOptions,
    enabled,
    staleTime: 2 * 60 * 1000,
  });

  return {
    trades: (data?.trades ?? []) as TicketFilterOption[],
    pendingReasons: (data?.pending_reasons ?? []) as PendingReasonOption[],
  };
}
