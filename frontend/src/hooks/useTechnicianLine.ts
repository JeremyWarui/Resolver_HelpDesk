import { useTicketFilterOptions } from '@/hooks/tickets/useTickets';
import { useAuthStore } from '@/stores/authStore';

/** A technician's header line: their trades and home campus, then `rest`. */
export function useTechnicianLine(rest: string | null): string {
  const user = useAuthStore((s) => s.user);
  const { trades } = useTicketFilterOptions();
  return [trades.map((t) => t.name).join(', '), user?.home_campus_name, rest].filter(Boolean).join(' · ');
}
