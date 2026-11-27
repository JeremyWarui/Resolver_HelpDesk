import { StatCardRow } from '@/components/shared/data/StatCard';
import { DataTable } from '@/components/shared/data/DataTable';
import { useTicketFigures } from '@/hooks/tickets/useTicketFigures';
import type { TicketView } from '@/constants/ticketColumns';

/** The Tickets page of the admin, HOD and HOS (S1), and the manager's every campus, read only (A4). The server scopes the figures and the rows. */
export default function RoleTicketsPage({ view = 'tickets', onTicketSelect }: {
  view?: Extract<TicketView, 'tickets' | 'campusTickets'>;
  onTicketSelect?: (ticketId: number) => void;
}) {
  const figures = useTicketFigures('supervisor');
  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <StatCardRow {...figures} />
      <DataTable
        view={view}
        onOpen={onTicketSelect && ((t) => onTicketSelect(t.id))}
        empty={{ title: 'No tickets yet', body: 'Jobs raised in your scope show up here.' }}
      />
    </div>
  );
}
