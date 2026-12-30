// The escalation check, as the admin's SLA Rules page reads and runs it.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getEscalationStatus, previewEscalations, runEscalations } from '@/lib/api/tickets';
import type { EscalationStatus } from '@/types';

const STATUS_KEY = ['escalations'] as const;

/** The check's state, refreshed every minute so a scheduled run shows up on its own. */
export function useEscalationStatus() {
  const { data, isLoading, error } = useQuery<EscalationStatus>({
    queryKey: STATUS_KEY,
    queryFn: getEscalationStatus,
    refetchInterval: 60 * 1000,
  });
  return { status: data ?? null, loading: isLoading, error };
}

/** What a run now would move. Read fresh each time the preview opens. */
export function useEscalationPreview(open: boolean) {
  return useQuery({
    queryKey: [...STATUS_KEY, 'preview'],
    queryFn: previewEscalations,
    enabled: open,
    staleTime: 0,
    gcTime: 0,
  });
}

/** Runs the check now, then reloads what it may have changed. A failed run may still have moved some tickets. */
export function useRunEscalations() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: runEscalations,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: STATUS_KEY });
      queryClient.invalidateQueries({ queryKey: ['tickets'] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
  });
}
