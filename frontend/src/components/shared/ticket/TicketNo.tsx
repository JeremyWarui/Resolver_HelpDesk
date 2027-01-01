import { ArrowUpRight } from 'lucide-react';
import { ESCALATION_LEVEL } from '@/constants/roles';

/**
 * A ticket's number in a table, without its campus: JC-00042/1. The campus stays in the text for screen readers
 * and the full number shows on hover. `level` marks who the ticket has been escalated to.
 */
export function TicketNo({ no, level }: { no: string; level?: 'hos' | 'hod' | null }) {
  const [, kind, campus, rest] = /^(\w+-)(\w+-)(.+)$/.exec(no) ?? [null, '', '', no];
  const went = level && `Escalated to ${ESCALATION_LEVEL[level].short}`;
  return (
    <span className="flex items-center gap-0.5 text-ui font-semibold whitespace-nowrap text-text">
      <span title={no} className="hover:underline">{kind}<span className="sr-only">{campus}</span>{rest}</span>
      {went && <span role="img" aria-label={went} title={went} className="shrink-0 text-pill-high"><ArrowUpRight className="size-3.5" aria-hidden /></span>}
    </span>
  );
}
