import { useQuery } from '@tanstack/react-query';
import { getTechnicians } from '@/lib/api/users';
import { loadOf } from '@/hooks/load';
import type { Technician, Ticket } from '@/types';

/** The technicians the viewer can see, idle ones included; `campus` and `trade` narrow the list. */
export function useTechnicians(
  { campus, trade }: { campus?: number; trade?: number } = {},
  { enabled = true }: { enabled?: boolean } = {},
) {
  const query = useQuery<Technician[]>({
    queryKey: ['technicians', { campus, trade }],
    queryFn: () => getTechnicians({ campus, trade }),
    enabled,
    staleTime: 2 * 60 * 1000,
  });
  return { technicians: query.data ?? [], ...loadOf(query) };
}

/** The technicians who cover a ticket's section at its campus; the server matches the two as a pair. */
export function useFitTechnicians(ticket: Pick<Ticket, 'requester_campus' | 'trade'>, enabled = true) {
  const { technicians, loading } = useTechnicians({ campus: ticket.requester_campus.id, trade: ticket.trade.id }, { enabled });
  return { fit: technicians, loading };
}
