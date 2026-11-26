import { useState } from 'react';
import { Plus } from 'lucide-react';
import { EmptyState } from '@/components/shared/feedback/EmptyState';
import { Button } from '@/components/ui/button';
import { FilterPills } from '@/components/shared/data/FilterPills';
import { TicketTable } from '@/components/shared/ticket/TicketTable';
import { RatingModal } from './RatingModal';
import { StatCardRow } from '@/components/shared/data/StatCard';
import { useTicketFigures } from '@/hooks/tickets/useTicketFigures';
import { useTicketTable } from '@/hooks/tickets/useTicketTable';
import { ALL_TICKET_STATUSES, statusPills } from '@/constants/tickets';
import type { Ticket, TicketsParams } from '@/types';

const STATUS_PILLS = statusPills(ALL_TICKET_STATUSES);
// Only tickets the caller raised, whatever their role.
const MINE: Partial<TicketsParams> = { mine: 1 };

interface MyTicketsPageProps {
  onNavigate?: (section: 'dashboard' | 'userTickets' | 'submitTicket') => void;
  onTicketSelect?: (ticketId: number) => void;
}

const MyTicketsPage = ({ onNavigate, onTicketSelect }: MyTicketsPageProps) => {
  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(null);
  const [ratingTicket, setRatingTicket] = useState<Ticket | null>(null);

  const table = useTicketTable({ defaultPageSize: 20, fixedParams: MINE });
  const figures = useTicketFigures();
  const { tickets, loading, statusFilter: activeFilter, setStatusFilter: handleFilterChange } = table;

  function handleRowClick(ticket: Ticket) {
    setSelectedTicketId(ticket.id);
    onTicketSelect?.(ticket.id);
  }

  function handleRate(ticket: Ticket) {
    setRatingTicket(ticket);
  }

  // RatingModal refreshes the ticket lists itself.
  function handleRatingSuccess() {
    setRatingTicket(null);
  }

  return (
    <div className="flex flex-col h-full bg-muted/30">
      {/* Page header */}
      <div className="px-4 py-3 border-b bg-background flex items-center justify-between shrink-0">
        <div />
        <Button
          size="sm"
         
          className="gap-1.5"
          onClick={() => onNavigate?.('submitTicket')}
        >
          <Plus className="h-4 w-4" />
          New Ticket
        </Button>
      </div>

      {/* Stat cards */}
      <div className="px-4 py-3 border-b bg-background shrink-0">
        <StatCardRow {...figures} />
      </div>

      {/* Filter pills */}
      <div className="px-4 py-2 border-b bg-background shrink-0">
        <FilterPills
          pills={STATUS_PILLS}
          active={activeFilter}
          onChange={handleFilterChange}
          className="justify-end"
        />
      </div>

      {/* Table area */}
      <div className="flex-1 overflow-auto px-4 py-3">
        {!loading && tickets.length === 0 && activeFilter === 'all' && !table.search ? (
          <EmptyState
            kind="empty"
            title="No requests yet"
            body="When you report something, you can follow every job here."
            action={<Button onClick={() => onNavigate?.('submitTicket')}><Plus />New request</Button>}
          />
        ) : (
          <TicketTable
            tickets={tickets}
            variant="my-tickets"
            title="My Posted Tickets"
            loading={loading}
            onRowClick={handleRowClick}
            onRate={handleRate}
            selectedRowId={selectedTicketId}
            pagination={table.pagination}
            emptyMessage={`No ${activeFilter === 'all' ? '' : activeFilter.replace('_', ' ')} tickets`}
            emptyDescription={
              activeFilter === 'all'
                ? 'Raise a request to get started.'
                : 'Try a different filter.'
            }
          />
        )}
      </div>

      {/* Rating modal — opened via Rate & close action column */}
      {ratingTicket && (
        <RatingModal
          ticket={ratingTicket}
          open={ratingTicket != null}
          onClose={() => setRatingTicket(null)}
          onSuccess={handleRatingSuccess}
        />
      )}
    </div>
  );
};

export default MyTicketsPage;
