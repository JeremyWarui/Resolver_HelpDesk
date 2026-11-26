// The staff working log on one job: what people wrote. What
// happened to the job is the Activity tab, never here.

import { SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { Avatar } from '@/components/shared/ticket/ActivityList';
import { relation } from '@/utils/identity';
import { clockTime } from '@/utils/date';
import type { TicketComment } from '@/lib/api/tickets';
import type { Ticket } from '@/types';

export function CommentList({ ticket, comments, me, loading }: {
  ticket: Ticket;
  comments: TicketComment[];
  me: number | undefined;
  loading: boolean;
}) {
  if (loading) return <SkeletonRows label="Loading comments…" />;
  if (comments.length === 0) return <p className="py-8 text-center text-ui text-text-muted">No comments yet.</p>;

  return (
    <ol aria-label="Comments" className="flex flex-col gap-4">
      {comments.map((c) => (
        <li key={c.id} className="flex gap-2.5">
          <Avatar name={c.author.full_name} tone={relation(c.author, ticket, me)} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex gap-2 text-detail">
              <b className="flex-1 font-semibold">{c.author.id === me ? 'You' : c.author.full_name}</b>
              <span className="text-xs tabular-nums text-text-muted">{clockTime(c.created_at, true)}</span>
            </div>
            <p className="rounded-lg border border-divider bg-row-group px-3 py-2.25 text-ui leading-[1.45] whitespace-pre-wrap">{c.body}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
