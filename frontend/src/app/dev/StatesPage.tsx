import type { ReactNode } from 'react';
import { Plus, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';

/** A card the states sit in, as a page's panel holds them. */
const Box = ({ children }: { children: ReactNode }) => <div className="rounded-lg border border-card-border bg-card">{children}</div>;

/** Every empty, loading and error state side by side: the page the R7 visual spec compares. Registered in development only. */
export default function StatesPage() {
  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <div className="grid grid-cols-3 gap-3.5">
        <Box>
          <EmptyState
            kind="done"
            title="No active jobs"
            body="You are all caught up. New jobs for Plumbing show up here when the section head assigns them."
            action={<Button variant="outline">See available jobs</Button>}
          />
        </Box>
        <Box>
          <EmptyState kind="no-match" title="No jobs match" body="Nothing for “Masonry” on hold. Try another filter." action={<Button variant="outline">Clear filters</Button>} />
        </Box>
        <Box>
          <EmptyState kind="error" title="Could not load jobs" body="Check your connection. Nothing you entered was lost." action={<Button>Try again</Button>} />
        </Box>
      </div>
      <div className="grid grid-cols-3 gap-3.5">
        <Box>
          <EmptyState kind="empty" title="No requests yet" body="When you report something, you can follow every job here." action={<Button><Plus />New Ticket</Button>} />
        </Box>
        <Box>
          <EmptyState kind="empty" icon={Star} title="Nothing to rate" body="Resolved jobs wait here for your stars." />
        </Box>
        <Box>
          <SkeletonRows label="Loading jobs…" />
        </Box>
      </div>
    </div>
  );
}
