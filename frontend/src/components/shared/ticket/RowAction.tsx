import { Button } from '@/components/ui/button';
import { MOVE_LABEL, NEXT_MOVE } from '@/constants/tickets';
import { canClaim, useQuickMove } from '@/hooks/tickets/useQuickMove';
import { useAuthStore } from '@/stores/authStore';
import type { Ticket } from '@/types';

/** A technician's next move on a ticket, as one button: claim it, start it or resume it, or open it to say what was done. */
export function RowAction({ ticket, onOpen, className }: { ticket: Ticket; onOpen: (ticket: Ticket) => void; className?: string }) {
  const me = useAuthStore((s) => s.user?.id);
  const { quickMove, busy } = useQuickMove();
  const next = NEXT_MOVE[ticket.status];
  if (!next || (ticket.assigned_to?.id !== me && !canClaim(ticket))) return null;
  return (
    // The cell takes the press, so a second one on a button already saving does not open the row.
    <span onClick={(e) => e.stopPropagation()}>
      <Button variant="outline" size="sm" className={className} disabled={busy.has(ticket.id)}
        aria-label={`${MOVE_LABEL[next]} ${ticket.ticket_no}, ${ticket.service_item}`}
        onClick={() => (next === 'resolve' ? onOpen(ticket) : void quickMove(ticket, next))}>
        {MOVE_LABEL[next]}
      </Button>
    </span>
  );
}
