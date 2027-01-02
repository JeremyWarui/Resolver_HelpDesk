import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { getTicketById, getTicketTimeline, getAttachments, getComments } from '@/lib/api/tickets';
import type { TicketAttachmentRow, TicketComment } from '@/lib/api/tickets';
import { loadOf, type Load } from '@/hooks/load';
import type { Ticket, TicketTimelineEvent } from '@/types';

interface UseTicketDetailResult extends Load {
  ticket: Ticket | null;
  /** There is no such ticket, or it is outside what the viewer may open. */
  missing: boolean;
}

interface UseTicketTimelineResult {
  events: TicketTimelineEvent[];
  loading: boolean;
}

export function useTicketDetail(ticketId: number | null): UseTicketDetailResult {
  const query = useQuery<Ticket>({
    queryKey: ['ticket', ticketId],
    queryFn: () => getTicketById(ticketId!),
    enabled: ticketId != null,
    staleTime: 30 * 1000,
  });

  return {
    ticket: query.data ?? null,
    missing: isAxiosError(query.error) && [403, 404].includes(query.error.response?.status ?? 0),
    ...loadOf(query),
  };
}

export function useTicketTimeline(ticketId: number | null): UseTicketTimelineResult {
  const { data, isLoading } = useQuery<TicketTimelineEvent[]>({
    queryKey: ['ticket', ticketId, 'timeline'],
    queryFn: () => getTicketTimeline(ticketId!),
    enabled: ticketId != null,
    staleTime: 0,
    retry: 1,
  });

  return { events: data ?? [], loading: isLoading };
}

export function useTicketAttachments(ticketId: number | null) {
  const { data } = useQuery<TicketAttachmentRow[]>({
    queryKey: ['ticket', ticketId, 'attachments'],
    queryFn: () => getAttachments(ticketId!),
    enabled: ticketId != null,
    staleTime: 30 * 1000,
  });

  return { attachments: data ?? [] };
}

export function useTicketComments(ticketId: number | null) {
  const { data, isLoading } = useQuery<TicketComment[]>({
    queryKey: ['ticket-comments', ticketId],
    queryFn: () => getComments(ticketId!),
    enabled: ticketId != null,
    staleTime: 60 * 1000,
  });

  return { comments: data ?? [], loading: isLoading };
}

/** Refetches what shows a job after it changed: the one named, or every open one when several may have. */
export function useTicketInvalidate() {
  const queryClient = useQueryClient();
  return (ticketId?: number) => {
    const which = ticketId ? [ticketId] : [];
    // A prefix: the ticket, its timeline and its attachments.
    queryClient.invalidateQueries({ queryKey: ['ticket', ...which] });
    queryClient.invalidateQueries({ queryKey: ['ticket-comments', ...which] });
    // Every list, the sidebar counts with them, the figures, and how many jobs each technician has.
    queryClient.invalidateQueries({ queryKey: ['tickets'] });
    queryClient.invalidateQueries({ queryKey: ['analytics'] });
    queryClient.invalidateQueries({ queryKey: ['technicians'] });
  };
}
