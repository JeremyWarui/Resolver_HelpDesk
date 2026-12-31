import { useId, useState } from 'react';
import { toast } from 'sonner';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ConfirmDialog } from '@/components/shared/feedback/ConfirmDialog';
import { AREA } from '@/components/shared/forms/field';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { reopenTicket } from '@/lib/api/tickets';
import type { Ticket } from '@/types';

/** Asks what is still wrong, and sends a resolved or closed job back to the queue with it. */
export function ReopenDialog({ job, said = '', onClose }: {
  job: Pick<Ticket, 'id' | 'ticket_no'>;
  /** What the reader already wrote about the fix. */
  said?: string;
  onClose: () => void;
}) {
  const [note, setNote] = useState(said);
  const [busy, setBusy] = useState(false);
  const invalidate = useTicketInvalidate();
  const noteId = useId();

  async function reopen() {
    setBusy(true);
    try {
      await reopenTicket(job.id, note.trim());
      toast.info(`${job.ticket_no} reopened.`);
      onClose();
    } catch {
      toast.error('Could not reopen it. Please try again.');
    } finally {
      invalidate(job.id);
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(next) => !next && onClose()}
      title="Reopen this job"
      description="It goes back to the queue, unassigned, with a fresh clock."
      confirmLabel="Reopen"
      onConfirm={reopen}
      loading={busy}
      disabled={!note.trim()}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={noteId} className="text-detail">What is still wrong? (needed)</Label>
        <Textarea id={noteId} rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={AREA} />
      </div>
    </ConfirmDialog>
  );
}
