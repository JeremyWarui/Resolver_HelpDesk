import { useState } from 'react';
import { bulkAssign, undoBulkAssign } from '@/lib/api/tickets';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { handleDRFError } from '@/utils/handleDRFError';
import type { BulkResult, Ticket } from '@/types';

/** What bulk assign needs of a job: which one, and who held it when it was shown. */
type BulkJob = Pick<Ticket, 'id' | 'assigned_to'>;

interface BulkAssignRequest {
  /** The jobs as the table showed them, so a job someone else took since is left alone. */
  jobs: BulkJob[];
  assignee: { id: number; full_name: string };
  /** A priority id for every job; none keeps each job's own. */
  priorityId?: number;
  note?: string;
  /** Assign even a job someone else took since it was loaded. */
  force?: boolean;
}

/** Assigns jobs to one technician in one request, and undoes it. The server says what became of each job; null when it did not answer. */
export function useBulkAssign() {
  const invalidate = useTicketInvalidate();
  const [busy, setBusy] = useState(false);

  async function assign(req: BulkAssignRequest): Promise<BulkResult | null> {
    setBusy(true);
    try {
      return await bulkAssign({
        jobs: req.jobs.map((j) => ({ id: j.id, holder: j.assigned_to?.id ?? null })),
        assigned_to: req.assignee.id,
        ...(req.priorityId != null ? { priority: req.priorityId } : {}),
        ...(req.note?.trim() ? { note: req.note.trim() } : {}),
        ...(req.force ? { force: true } : {}),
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
