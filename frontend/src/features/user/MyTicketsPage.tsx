import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/shared/data/DataTable';
import { StatCardRow } from '@/components/shared/data/StatCard';
import { RatingModal } from './RatingModal';
import { useTicketFigures } from '@/hooks/tickets/useTicketFigures';
import type { Ticket } from '@/types';

interface MyTicketsPageProps {
  onNavigate?: (section: 'dashboard' | 'userTickets' | 'submitTicket') => void;
  onTicketSelect?: (ticketId: number) => void;
}

/** The tickets this account raised: a requester's My Tickets, and every staff role's My Requests. */
const MyTicketsPage = ({ onNavigate, onTicketSelect }: MyTicketsPageProps) => {
  const [ratingTicket, setRatingTicket] = useState<Ticket | null>(null);
  const figures = useTicketFigures('requester');
  const raise = (label: string) => <Button onClick={() => onNavigate?.('submitTicket')}><Plus />{label}</Button>;

  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <div className="flex justify-end">{raise('New Ticket')}</div>
      <StatCardRow {...figures} />
      <DataTable
        view="myTickets"
        onOpen={(t) => onTicketSelect?.(t.id)}
        actions={{ onRate: setRatingTicket }}
        empty={{ title: 'No requests yet', body: 'When you report something, you can follow every job here.', action: raise('New request') }}
      />
      {/* RatingModal refreshes the ticket lists itself. */}
      {ratingTicket && (
        <RatingModal ticket={ratingTicket} open onClose={() => setRatingTicket(null)} onSuccess={() => setRatingTicket(null)} />
      )}
    </div>
  );
};

export default MyTicketsPage;
