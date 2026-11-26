import { StatCardRow } from '@/components/shared/data/StatCard';
import { DataTable } from '@/components/shared/data/DataTable';
import { useTicketFigures } from '@/hooks/tickets/useTicketFigures';

/** The Tickets page of the admin, manager, HOD and HOS: S1. The server scopes the figures and the rows. */
export default function RoleTicketsPage({ onTicketSelect }: { onTicketSelect?: (ticketId: number) => void }) {
  const figures = useTicketFigures('supervisor');
  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <StatCardRow {...figures} />
      <DataTable
        view="tickets"
        onOpen={onTicketSelect && ((t) => onTicketSelect(t.id))}
        empty={{ title: 'No tickets yet', body: 'Jobs raised in your scope show up here.' }}
      />
    </div>
  );
}
