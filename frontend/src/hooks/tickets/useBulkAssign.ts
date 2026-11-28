import { useState } from 'react';
import { bulkAssign } from '@/lib/api/tickets';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import type { BulkResult, Ticket } from '@/types';

/** What bulk assign needs of a job: which one, and who held it when it was shown. */
export type BulkJob = Pick<Ticket, 'id' | 'assigned_to'>;

export interface BulkAssignRequest {
  /** The jobs as the table showed them, so a job someone else took since is left alone. */
  jobs: BulkJob[];
  assignee: { id: number; full_name: string };
  /** A priority id for every job; none keeps each job's own. */
  priorityId?: number;
  note?: string;
  /** Assign even a job someone else took since it was loaded. */
  force?: boolean;
}

/** Assigns several jobs to one technician in one request; the server says what became of each. */
export function useBulkAssign() {
  const invalidate = useTicketInvalidate();
  const [busy, setBusy] = useState(false);

  async function assign(req: BulkAssignRequest): Promise<BulkResult> {
    setBusy(true);
    try {
      return await bulkAssign({
        jobs: req.jobs.map((j) => ({ id: j.id, holder: j.assigned_to?.id ?? null })),
        assigned_to: req.assignee.id,
        ...(req.priorityId != null ? { priority: req.priorityId } : {}),
        ...(req.note?.trim() ? { note: req.note.trim() } : {}),
        ...(req.force ? { force: true } : {}),
      });
    } finally {
      invalidate();
      setBusy(false);
    }
  }

  return { assign, busy };
}
