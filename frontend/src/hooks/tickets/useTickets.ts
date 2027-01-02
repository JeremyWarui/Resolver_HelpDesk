// Reading lists: tickets, ratings, and the options the table's filters offer.

import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import {
  getTickets,
  getFeedback,
  getFeedbackSummary,
  getTicketFilterOptions,
  type TicketFilterOption,
  type PendingReasonOption,
} from '@/lib/api/tickets';
import { loadOf, type Load } from '@/hooks/load';
import type { ReportParams, Ticket, TicketsParams } from '@/types';

/** The same empty list every time, so a loading table does not see new rows on each render. */
const NO_TICKETS: Ticket[] = [];

interface UseTicketsResult extends Load {
  tickets: Ticket[];
  totalTickets: number;
  /** The server has no such page: its last job has moved on. */
  pageGone: boolean;
}

/** A page of the tickets the viewer can see, narrowed by `params`. */
export const useTickets = (params?: TicketsParams, enabled = true): UseTicketsResult => {
  const query = useQuery({
    queryKey: ['tickets', params],
    queryFn: () => getTickets(params),
    enabled,
    staleTime: 0,
    placeholderData: (prev) => prev,
  });

  const { data, error, isFetching } = query;
  return {
    tickets: data?.results ?? NO_TICKETS,
    totalTickets: data?.count ?? 0,
    ...loadOf(query),
    pageGone: !isFetching && isAxiosError(error) && error.response?.status === 404,
  };
};

/** The period's ratings, newest first, a page more each time `more` is called. */
export function useRatings(params: ReportParams & { rating?: string; commented?: 1 }) {
  const query = useInfiniteQuery({
    queryKey: ['tickets', 'feedback', params],
    queryFn: ({ pageParam }) => getFeedback({ ...params, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (last, _all, page) => (last.next ? page + 1 : undefined),
    staleTime: 60 * 1000,
  });
  return {
    ratings: query.data?.pages.flatMap((p) => p.results) ?? [], ...loadOf(query),
    hasMore: query.hasNextPage, loadingMore: query.isFetchingNextPage, more: () => void query.fetchNextPage(),
  };
}

/** The period's rating figures, over every rating in it. */
export function useFeedbackSummary(params: ReportParams) {
  return useQuery({ queryKey: ['tickets', 'feedback', 'summary', params], queryFn: () => getFeedbackSummary(params), staleTime: 60 * 1000, placeholderData: keepPreviousData });
}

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
