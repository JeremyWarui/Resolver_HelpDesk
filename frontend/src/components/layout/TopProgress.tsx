import { useEffect, useState } from 'react';
import { useIsFetching } from '@tanstack/react-query';
import { usePagesLoading } from '@/lib/lazyPage';

/** How long loading must last before the bar shows, so a quick change never flickers. */
const SHOW_AFTER_MS = 150;

/**
 * A thin bar across the top while a page is on its way: its code, or data it
 * has never had. A cached list refreshing in the background does not count.
 */
export function TopProgress() {
  const fetching = useIsFetching({ predicate: (q) => q.state.data === undefined });
  const busy = usePagesLoading() + fetching > 0;
  const [waited, setWaited] = useState(false);
  if (!busy && waited) setWaited(false);

  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setWaited(true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [busy]);

  if (!busy || !waited) return null;
  return (
    <div role="progressbar" aria-label="Loading the page" className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden">
      <span className="block h-full w-1/3 animate-top-progress bg-action" />
    </div>
  );
}
