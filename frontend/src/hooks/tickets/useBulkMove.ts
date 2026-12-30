import { useState } from 'react';
import { toast } from 'sonner';
import { moveJob } from '@/lib/api/tickets';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { useAuthStore } from '@/stores/authStore';
import { drfMessages } from '@/utils/handleDRFError';
import { plural } from '@/utils/format';
import type { Ticket } from '@/types';

type BulkMove = 'start' | 'hold' | 'resolve';

/** For each move: the status a job must be in, and what the messages say. */
const MOVES: Record<BulkMove, { from: Ticket['status']; done: string; skipped: string }> = {
  start: { from: 'assigned', done: 'Started', skipped: 'already started or not yours' },
  hold: { from: 'in_progress', done: 'Put on hold', skipped: 'not in progress, or not yours' },
  resolve: { from: 'in_progress', done: 'Resolved', skipped: 'not in progress, or not yours' },
};

/** Starts, holds or resolves the technician's own jobs among `jobs`, then says what became of them. */
export function useBulkMove(jobs: Ticket[]) {
  const me = useAuthStore((s) => s.user?.id);
  const invalidate = useTicketInvalidate();
  const [busy, setBusy] = useState(false);

  /** The jobs a move applies to. */
  const jobsFor = (move: BulkMove) =>
    jobs.filter((t) => t.assigned_to?.id === me && t.status === MOVES[move].from);

  async function run(move: BulkMove, note: { words?: string; reason?: string } = {}) {
    const targets = jobsFor(move);
    const refused: string[] = [];
    setBusy(true);
    for (const job of targets) {
      try {
        await moveJob(job.id, move, note);
      } catch (error) {
        refused.push(`${job.ticket_no}: ${drfMessages(error).join(' ') || 'the server refused it.'}`);
      }
    }
    invalidate();
    setBusy(false);

    const done = targets.length - refused.length;
    const skipped = jobs.length - targets.length;
    if (done) toast.success(`${MOVES[move].done} ${plural(done, 'job')}.`);
    if (refused.length) toast.error(refused.join(' '));
    if (skipped) toast.info(`${skipped} left as ${skipped === 1 ? 'it was' : 'they were'}: ${MOVES[move].skipped}.`);
  }

  return { jobsFor, run, busy };
}
