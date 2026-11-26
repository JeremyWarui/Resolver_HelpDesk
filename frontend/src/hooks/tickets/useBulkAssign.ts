import { useState } from 'react';
import { assignTicket, getTicketById } from '@/lib/api/tickets';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { drfMessages } from '@/utils/handleDRFError';
import { timeAgo } from '@/utils/date';
import type { BulkJobResult, BulkResult, Ticket } from '@/types';

/** What bulk assign needs of a job: which one, and who held it when it was shown. */
export type BulkJob = Pick<Ticket, 'id' | 'ticket_no' | 'assigned_to'>;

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

/**
 * Assigns several jobs to one technician, one call per job, and says what
 * became of each. Jobs are independent: one refused never stops the rest.
 *
 * The calls go one after another, never together: each writes its ticket under
 * a row lock, and parallel writes to one card's jobs can collide.
 */
export function useBulkAssign() {
  const invalidate = useTicketInvalidate();
  const [busy, setBusy] = useState(false);

  async function assignOne(job: BulkJob, req: BulkAssignRequest): Promise<BulkJobResult> {
    const base = { id: job.id, ticket_no: job.ticket_no };
    try {
      if (!req.force) {
        const now = await getTicketById(job.id);
        const holder = now.assigned_to;
        if (holder && holder.id !== job.assigned_to?.id && holder.id !== req.assignee.id) {
          return { ...base, ok: false, holder: { id: holder.id, full_name: holder.full_name }, reason: `${holder.full_name} took it ${timeAgo(now.updated_at)}.` };
        }
      }
      await assignTicket(job.id, req.assignee.id, req.priorityId, req.note);
      return { ...base, ok: true };
    } catch (error) {
      return { ...base, ok: false, reason: drfMessages(error).join(' ') || 'The server refused it.' };
    }
  }

  async function assign(req: BulkAssignRequest): Promise<BulkResult> {
    setBusy(true);
    try {
      const jobs: BulkJobResult[] = [];
      for (const job of req.jobs) jobs.push(await assignOne(job, req));
      return { assignee: req.assignee, jobs };
    } finally {
      invalidate();
      setBusy(false);
    }
  }

  return { assign, busy };
}
