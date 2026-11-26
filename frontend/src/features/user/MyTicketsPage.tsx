import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/shared/data/DataTable';
import { StatCardRow } from '@/components/shared/data/StatCard';
import { useRating } from '@/hooks/tickets/useRating';
import { useTicketFigures } from '@/hooks/tickets/useTicketFigures';

interface MyTicketsPageProps {
  onNavigate?: (section: 'dashboard' | 'userTickets' | 'submitTicket') => void;
  onTicketSelect?: (ticketId: number) => void;
}

/** The tickets this account raised: a requester's My Tickets, and every staff role's My Requests. */
const MyTicketsPage = ({ onNavigate, onTicketSelect }: MyTicketsPageProps) => {
  const { rate } = useRating();
  const figures = useTicketFigures('requester');
  const raise = (label: string) => <Button onClick={() => onNavigate?.('submitTicket')}><Plus />{label}</Button>;

  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <div className="flex justify-end">{raise('New Ticket')}</div>
      <StatCardRow {...figures} />
      <DataTable
        view="myTickets"
        onOpen={(t) => onTicketSelect?.(t.id)}
        actions={{ onRate: (t, stars) => rate([t], stars) }}
        empty={{ title: 'No requests yet', body: 'When you report something, you can follow every job here.', action: raise('New request') }}
      />
    </div>
  );
};

export default MyTicketsPage;
