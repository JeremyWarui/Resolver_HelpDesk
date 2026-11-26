import { Plus, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';

/** Every empty, loading and error state side by side: the page the R7 visual spec compares. Registered in development only. */
export default function StatesPage() {
  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <div className="grid grid-cols-3 gap-3.5">
        <Card>
          <EmptyState
            kind="done"
            title="No active jobs"
            body="You are all caught up. New jobs for Plumbing show up here when the section head assigns them."
            action={<Button variant="outline">See available jobs</Button>}
          />
        </Card>
        <Card>
          <EmptyState kind="no-match" title="No jobs match" body="Nothing for “Masonry” on hold. Try another filter." action={<Button variant="outline">Clear filters</Button>} />
        </Card>
        <Card>
          <EmptyState kind="error" title="Could not load jobs" body="Check your connection. Nothing you entered was lost." action={<Button>Try again</Button>} />
        </Card>
      </div>
      <div className="grid grid-cols-3 gap-3.5">
        <Card>
          <EmptyState kind="empty" title="No requests yet" body="When you report something, you can follow every job here." action={<Button><Plus />New request</Button>} />
        </Card>
        <Card>
          <EmptyState kind="empty" icon={Star} title="Nothing to rate" body="Resolved jobs wait here for your stars." />
        </Card>
        <Card>
          <SkeletonRows label="Loading jobs…" />
        </Card>
      </div>
    </div>
  );
}
