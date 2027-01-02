import { MessageSquare } from 'lucide-react';
import type { Ticket } from '@/types';

/** Marks a ticket whose comments have something the reader has not seen. */
export function NewComment({ ticket }: { ticket: Pick<Ticket, 'new_comments'> }) {
  if (!ticket.new_comments) return null;
  const says = ticket.new_comments === 1 ? 'New comment' : `${ticket.new_comments} new comments`;
  return (
    <span title={says} className="ml-1.5 inline-flex h-5.5 items-center gap-1 rounded-full bg-comment-new-bg px-2 align-middle text-detail font-semibold text-comment-new">
      <MessageSquare className="size-3.25" aria-hidden />{ticket.new_comments}<span className="sr-only"> new</span>
    </span>
  );
}
