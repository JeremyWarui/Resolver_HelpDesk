import { MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { UPDATE_LABEL, updateActions, type UpdateAction } from '@/constants/tickets';
import { oneTapAction, useJobActions } from '@/hooks/tickets/useJobActions';
import { useAuthStore } from '@/stores/authStore';
import type { Ticket } from '@/types';

/**
 * A row's own moves, on the technician's table: claim a free job, or open the
 * job's Update tab with one of its next moves chosen.
 */
export function JobMenu({ ticket, onUpdate }: { ticket: Ticket; onUpdate?: (ticket: Ticket, action: UpdateAction) => void }) {
  const me = useAuthStore((s) => s.user?.id);
  const jobs = useJobActions();
  const claim = oneTapAction(ticket, me) === 'claim';
  const moves = ticket.assigned_to?.id === me ? updateActions(ticket) : [];
  if (!claim && (!onUpdate || moves.length === 0)) return null;

  return (
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-8 text-text-muted" aria-label={`Actions for ${ticket.ticket_no}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {claim ? (
            <DropdownMenuItem disabled={jobs.busy.has(ticket.id)} onSelect={() => jobs.run(ticket, 'claim')}>Claim</DropdownMenuItem>
          ) : (
            moves.map((a) => <DropdownMenuItem key={a} onSelect={() => onUpdate?.(ticket, a)}>{UPDATE_LABEL[a]}…</DropdownMenuItem>)
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}
