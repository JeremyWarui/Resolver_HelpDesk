import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { toast } from 'sonner';
import { toJobs, type RequestRow } from '@/components/shared/request/draft';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { addJobsToCard, createJobCard, uploadAttachments } from '@/lib/api/tickets';
import { handleDRFError } from '@/utils/handleDRFError';

interface Request { rows: RequestRow[]; contact: string; onCreated: () => void }

/** Sends a request as a new job card, or onto `cardNo`. Gives the card's number, or null if it failed. `busy` holds on every page until it is done, wherever it was sent from. */
export function useSendRequest(cardNo?: string) {
  const invalidate = useTicketInvalidate();
  const queryClient = useQueryClient();
  const mutationKey = ['send-request', cardNo ?? ''];

  const { mutateAsync } = useMutation({
    mutationKey,
    mutationFn: async ({ rows, contact, onCreated }: Request) => {
      const jobs = toJobs(rows);
      const card = cardNo ? await addJobsToCard(cardNo, { jobs }) : await createJobCard({ jobs, contact_phone: contact.trim() });
      onCreated();
      // Photos go up once the jobs exist.
      const failed: string[] = [];
      for (const [i, { files }] of rows.entries()) {
        const job = card.jobs[i];
        if (!job || files.length === 0) continue;
        try {
          await uploadAttachments(job.id, files, 'before');
        } catch {
          failed.push(job.ticket_no);
        }
      }
      if (failed.length) toast.warning(`${card.card_no} is sent, but the photos on ${failed.join(', ')} did not upload. Add them from each job.`);
      return card.card_no;
    },
    onSettled: () => invalidate(),
  });

  /** `onCreated` runs once the card exists, before its photos go up. */
  async function send(rows: RequestRow[], contact: string, onCreated: () => void): Promise<string | null> {
    if (queryClient.isMutating({ mutationKey })) return null;
    try {
      return await mutateAsync({ rows, contact, onCreated });
    } catch (error) {
      // With no answer the card may exist all the same.
      if (isAxiosError(error) && !error.response) toast.error('No answer from the server. Look in your tickets before you send again: it may have gone through.');
      else handleDRFError(error, 'The request did not send. Please try again.');
      return null;
    }
  }

  return { send, busy: useIsMutating({ mutationKey }) > 0 };
}
