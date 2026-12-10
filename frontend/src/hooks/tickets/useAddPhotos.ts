import { toast } from 'sonner';
import { uploadAttachments, type PhotoStage } from '@/lib/api/tickets';
import { useTicketInvalidate } from './useTicketDetail';

/** Adds photos to a job on their own, saying how it went. Resolves to whether they went up. */
export function useAddPhotos() {
  const invalidate = useTicketInvalidate();

  return async function addPhotos(ticketId: number, files: File[], stage?: PhotoStage): Promise<boolean> {
    if (!files.length) return false;
    try {
      await uploadAttachments(ticketId, files, stage);
      toast.success(files.length === 1 ? 'Photo added.' : `${files.length} photos added.`);
      return true;
    } catch {
      toast.error('Could not add the photo.');
      return false;
    } finally {
      invalidate(ticketId);
    }
  };
}
