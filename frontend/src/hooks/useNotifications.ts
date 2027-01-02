import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  getNotificationPage,
  markAllRead as markAllReadApi,
  markRead as markReadApi,
  type NotificationFeed,
  type NotificationQuery,
} from '@/lib/api/notifications';
import { loadOf } from '@/hooks/load';
import type { AppNotification } from '@/types';

const KEY = ['notifications'] as const;

/** How often to ask for new notifications. */
const POLL_MS = 60_000;

/** Shows a change on screen before the server answers, and puts the old feed back if the server refuses it. */
function showAtOnce<Input>(queryClient: QueryClient, change: (feed: NotificationFeed, input: Input) => NotificationFeed) {
  return {
    onMutate: async (input: Input) => {
      // Exact, so a Load more on the Notifications page is not cancelled too.
      await queryClient.cancelQueries({ queryKey: KEY, exact: true });
      const previous = queryClient.getQueryData<NotificationFeed>(KEY);
      if (previous) queryClient.setQueryData(KEY, change(previous, input));
      return { previous };
    },
    onError: (_error: Error, _input: Input, context?: { previous?: NotificationFeed }) => {
      if (context?.previous) queryClient.setQueryData(KEY, context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }),
  };
}

/** The newest notifications and the unread count, asked for every minute. */
export function useNotifications() {
  const queryClient = useQueryClient();

  const query = useQuery<NotificationFeed>({
    queryKey: KEY,
    queryFn: () => getNotificationPage({}),
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: true,
    // No polling while the tab is hidden; focusing it again refetches.
    refetchIntervalInBackground: false,
    staleTime: 30_000,
  });

  const markRead = useMutation({
    mutationFn: markReadApi,
    ...showAtOnce(queryClient, (feed, id: number) => {
      const wasUnread = feed.results.some((n) => n.id === id && !n.read);
      return {
        results: feed.results.map((n) => (n.id === id ? { ...n, read: true } : n)),
        unread_count: Math.max(0, feed.unread_count - (wasUnread ? 1 : 0)),
      };
    }),
  });

  const markAllRead = useMutation({
    mutationFn: () => {
      const shown = query.data?.results ?? [];
      return markAllReadApi(shown.length ? Math.max(...shown.map((n) => n.id)) : undefined);
    },
    ...showAtOnce<void>(queryClient, (feed) => ({
      results: feed.results.map((n) => ({ ...n, read: true })),
      unread_count: 0,
    })),
  });

  return {
    notifications: query.data?.results ?? [],
    unreadCount: query.data?.unread_count ?? 0,
    ...loadOf(query),
    markRead: (id: number) => markRead.mutate(id),
    markAllRead: () => markAllRead.mutate(),
    markingAll: markAllRead.isPending,
  };
}

/** Opens what a message is about, and reads it: its card when it covers several jobs, else its ticket. */
export function useOpenNotification(onOpen: (ticketId: number) => void, onCardOpen: (cardNo: string) => void) {
  const { markRead } = useNotifications();
  return (n: AppNotification) => {
    if (!n.read) markRead(n.id);
    if (n.card_no && (n.jobs?.length ?? 0) > 1) onCardOpen(n.card_no);
    else if (n.ticket_id != null) onOpen(n.ticket_id);
  };
}

/** The whole feed for the Notifications page, a page at a time. Marking a row read refreshes it too. */
export function useNotificationHistory(query: Omit<NotificationQuery, 'before'>) {
  const result = useInfiniteQuery({
    queryKey: [...KEY, 'history', query],
    queryFn: ({ pageParam }) => getNotificationPage({ ...query, before: pageParam }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => (last.has_more ? last.results[last.results.length - 1]?.id : undefined),
    staleTime: 30_000,
  });

  return {
    notifications: result.data?.pages.flatMap((p) => p.results) ?? [],
    ...loadOf(result),
    hasMore: result.hasNextPage,
    loadingMore: result.isFetchingNextPage,
    loadMore: () => result.fetchNextPage(),
  };
}
