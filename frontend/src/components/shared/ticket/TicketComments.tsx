import { useEffect, useState, type KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useTicketComments, useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { markCommentsRead } from '@/lib/api/notifications';
import { addComment } from '@/lib/api/tickets';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { Ticket } from '@/types';
import { moment } from '@/utils/date';

/** The comments on a ticket, oldest first, and where to write one. Seeing them marks their notifications read. */
export function TicketComments({ ticket, writes }: { ticket: Ticket; writes: boolean }) {
  const me = useAuthStore((s) => s.user?.id);
  const { comments } = useTicketComments(ticket.id);
  const invalidate = useTicketInvalidate();
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const newest = comments.find((c) => c.author.id !== me)?.id;
  useEffect(() => {
    if (!newest) return;
    void markCommentsRead(ticket.id).then(() => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['tickets'] });
    }, () => undefined);
  }, [newest, ticket.id, queryClient]);

  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      await addComment(ticket.id, body);
      setText('');
    } catch {
      toast.error('Could not send the comment.');
    } finally {
      invalidate(ticket.id);
      setBusy(false);
    }
  };

  if (!comments.length && !writes) return null;
  return (
    <section aria-label="Comments" className="flex min-w-0 flex-col gap-2.5 pt-4.5 max-sm:order-2 max-sm:border-t max-sm:border-card-border max-sm:p-4">
      <h3 className="text-value font-semibold">Comments{comments.length > 0 && ` (${comments.length})`}</h3>
      {comments.length > 0 && (
        <ol className="flex flex-col gap-2.5">
          {[...comments].reverse().map((c) => {
            const own = c.author.id === me;
            return (
              <li key={c.id} className={cn('max-w-[88%] rounded-lg border px-3 py-2.25 leading-snug wrap-anywhere', own ? 'self-end border-bubble-own-border bg-bubble-own' : 'self-start border-card-border bg-bubble')}>
                <p className="mb-0.5 flex items-baseline justify-between gap-3.5 text-row">
                  <b className="font-semibold">{own ? 'You' : c.author.full_name}</b>
                  <time dateTime={c.created_at} className="text-cell text-text-muted">{moment(c.created_at)}</time>
                </p>
                <p className="text-base whitespace-pre-wrap">{c.body}</p>
              </li>
            );
          })}
        </ol>
      )}
      {writes && (
        <div className="flex items-end gap-2.5">
          <Textarea aria-label="Comment" rows={2} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} className="min-w-0 flex-1 text-base"
            placeholder={`Write to ${ticket.assigned_to?.id === me ? 'the HOS' : ticket.assigned_to?.full_name}`}
            onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void send(); }} />
          <Button variant="outline" className="h-11" disabled={!text.trim() || busy} onClick={send}><Send />Send</Button>
        </div>
      )}
    </section>
  );
}
