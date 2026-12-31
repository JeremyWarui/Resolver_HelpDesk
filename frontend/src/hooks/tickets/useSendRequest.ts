import { useState } from 'react';
import { toast } from 'sonner';
import { toJobs, type TradeDraft } from '@/components/shared/request/draft';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { addJobsToCard, createJobCard, uploadAttachments } from '@/lib/api/tickets';
import { handleDRFError } from '@/utils/handleDRFError';

/** Sends a request as a new job card, or onto `cardNo`. Gives the card's number, how many jobs went and when the last is due, or null if it failed. */
export function useSendRequest(cardNo?: string) {
  const invalidate = useTicketInvalidate();
  const [busy, setBusy] = useState(false);

  async function send(trades: TradeDraft[], contact: string) {
    const planned = toJobs(trades);
    const payload = {
      jobs: planned.map((p) => p.job),
      ...(contact.trim() ? { contact_phone: contact.trim() } : {}),
    };
    setBusy(true);
    try {
      const card = cardNo ? await addJobsToCard(cardNo, payload) : await createJobCard(payload);
      // Photos go up once the jobs exist, to every job their issue made.
      const failed: string[] = [];
      for (const [i, { files }] of planned.entries()) {
        const job = card.jobs[i];
        if (!job || files.length === 0) continue;
        try {
          await uploadAttachments(job.id, files, 'before');
        } catch {
          failed.push(job.ticket_no);
        }
      }
      if (failed.length) toast.warning(`${card.card_no} is sent, but the photos on ${failed.join(', ')} did not upload. Add them from each job.`);
      return { cardNo: card.card_no, jobs: planned.length, dueBy: card.jobs.map((j) => j.resolution_due_at).sort().reverse()[0] };
    } catch (error) {
      handleDRFError(error, 'The request did not send. Please try again.');
      return null;
    } finally {
      invalidate();
      setBusy(false);
    }
  }

  return { send, busy };
}
