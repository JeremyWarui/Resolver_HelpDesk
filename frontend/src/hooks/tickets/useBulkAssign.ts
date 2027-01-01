import { useState } from 'react';
import { bulkAssign, undoBulkAssign } from '@/lib/api/tickets';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { handleDRFError } from '@/utils/handleDRFError';
import type { BulkResult, Ticket } from '@/types';

/** One job and the technician it goes to. */
interface Handout {
  /** As the table showed it, so a job someone else took since is left alone. */
  job: Pick<Ticket, 'id' | 'assigned_to'>;
  /** The technician's id. */
  to: number;
}

interface BulkAssignOptions {
  /** A priority id for every job; none keeps each job's own. */
  priorityId?: number;
  note?: string;
  /** Assign even a job someone else took since it was loaded. */
  force?: boolean;
}

/** Assigns jobs, each to its own technician, in one request, and undoes it. The server says what became of each job; null when it did not answer. */
export function useBulkAssign() {
  const invalidate = useTicketInvalidate();
  const [busy, setBusy] = useState(false);

  async function assign(handouts: Handout[], { priorityId, note, force }: BulkAssignOptions = {}): Promise<BulkResult | null> {
    setBusy(true);
    try {
      return await bulkAssign({
        jobs: handouts.map(({ job, to }) => ({ id: job.id, holder: job.assigned_to?.id ?? null, assigned_to: to })),
        ...(priorityId != null ? { priority: priorityId } : {}),
        ...(note?.trim() ? { note: note.trim() } : {}),
        ...(force ? { force: true } : {}),
      });
    } catch (error) {
      handleDRFError(error, 'No answer from the server. Check the job before trying again.');
      return null;
    } finally {
      invalidate();
      setBusy(false);
    }
  }

  /** Whether it was undone; when not, a toast says why. */
  async function undo(token: string): Promise<boolean> {
    setBusy(true);
    try {
      await undoBulkAssign(token);
      return true;
    } catch (error) {
      handleDRFError(error, 'Could not undo it.');
      return false;
    } finally {
      invalidate();
      setBusy(false);
    }
  }

  return { assign, undo, busy };
}
