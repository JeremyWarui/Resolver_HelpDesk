import { DataTable } from '@/components/shared/data/DataTable';
import { NewRequestButton } from '@/components/shared/request/NewRequestButton';

/** The tickets this account raised, by job card (N2): a requester's My Tickets, and every staff role's My Requests. */
export default function MyTicketsPage({ onRaise, onTicketSelect, onCardOpen }: {
  onRaise: () => void;
  onTicketSelect: (ticketId: number) => void;
  onCardOpen: (cardNo: string) => void;
}) {
  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <DataTable
        view="myTickets"
        onOpen={(t) => onTicketSelect(t.id)}
        onCard={onCardOpen}
        empty={{ title: 'No requests yet', body: 'When you report something, you can follow every job here.', action: <NewRequestButton onClick={onRaise} /> }}
      />
    </div>
  );
}
