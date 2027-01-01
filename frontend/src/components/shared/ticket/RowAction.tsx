import { Button } from '@/components/ui/button';
import { updateActions, UPDATE_LABEL, type UpdateAction } from '@/constants/tickets';
import { canClaim, useQuickMove } from '@/hooks/tickets/useQuickMove';
import { useAuthStore } from '@/stores/authStore';
import type { Ticket } from '@/types';

/** A technician's next move on a ticket, as one button: claim it, start it, or open its Update tab to resume or finish it. */
export function RowAction({ ticket, onUpdate }: { ticket: Ticket; onUpdate?: (ticket: Ticket, action: UpdateAction) => void }) {
  const me = useAuthStore((s) => s.user?.id);
  const { quickMove, busy } = useQuickMove();
  const quick = canClaim(ticket) ? 'claim' : ticket.status === 'assigned' ? 'start' : null;
  if (quick !== 'claim' && (ticket.assigned_to?.id !== me || updateActions(ticket).length === 0)) return null;

  const held = ticket.status === 'pending';
  const label = quick === 'claim' ? 'Claim' : quick === 'start' ? UPDATE_LABEL.start : held ? UPDATE_LABEL.resume : 'Update';
  return (
    // The cell takes the press, so a second one on a button already saving does not open the row.
    <span onClick={(e) => e.stopPropagation()}>
      <Button
        variant={quick ? 'default' : 'outline'}
        className="h-8 w-20 px-0"
        aria-label={`${label} ${ticket.ticket_no}`}
        disabled={busy.has(ticket.id)}
        onClick={() => {
          if (quick) void quickMove(ticket, quick);
          else onUpdate?.(ticket, held ? 'resume' : 'resolve');
        }}
      >
        {label}
      </Button>
    </span>
  );
}
