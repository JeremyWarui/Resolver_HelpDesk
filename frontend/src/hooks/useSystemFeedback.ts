import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getSystemFeedback,
  sendSystemFeedback,
  answerSystemFeedback,
} from '@/lib/api/systemFeedback';

const KEY = ['system-feedback'] as const;

/** The newest 100 entries; the admin's System Feedback page. */
export function useSystemFeedbackList() {
  const query = useQuery({
    queryKey: [...KEY, 'list'],
    queryFn: () => getSystemFeedback({ page_size: 100 }),
  });
  return {
    entries: query.data?.results ?? [],
    total: query.data?.count ?? 0,
    loading: query.isLoading,
  };
}

/** How many entries nobody has answered or closed: the admin's sidebar badge. */
export function useNewSystemFeedbackCount(enabled: boolean): number {
  const query = useQuery({
    queryKey: [...KEY, 'new-count'],
    queryFn: () => getSystemFeedback({ status: 'new', page_size: 1 }),
    enabled,
    staleTime: 60_000,
  });
  return query.data?.count ?? 0;
}

export function useAnswerSystemFeedback() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, answer }: { id: number; answer: { reply: string } | { status: 'closed' } }) =>
      answerSystemFeedback(id, answer),
    onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

export function useSendSystemFeedback() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: sendSystemFeedback,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}
