import type { UseQueryResult } from '@tanstack/react-query';

/** How a list's load stands. */
export interface Load {
  loading: boolean;
  /** It failed, and there is nothing older to show. */
  failed: boolean;
  retry: () => void;
}

export function loadOf(query: Pick<UseQueryResult, 'isLoading' | 'isLoadingError' | 'refetch'>): Load {
  return { loading: query.isLoading, failed: query.isLoadingError, retry: () => void query.refetch() };
}

/** Several loads as one. Trying again repeats only what failed. */
export function joined(...loads: Load[]): Load {
  return {
    loading: loads.some((l) => l.loading),
    failed: loads.some((l) => l.failed),
    retry: () => loads.filter((l) => l.failed).forEach((l) => l.retry()),
  };
}
