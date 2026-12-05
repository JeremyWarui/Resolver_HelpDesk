import { useQuery } from '@tanstack/react-query';
import { getTickets } from '@/lib/api/tickets';
import { useTechnicianLine } from '@/hooks/useTechnicianLine';
import { useAuthStore } from '@/stores/authStore';

/** My Jobs' header line: "Plumbing · Nairobi · 4 active, 1 overdue". */
export function MyJobsLine() {
  const user = useAuthStore((s) => s.user);
  const count = (params: { status?: string; overdue?: '1' }) => ({
    queryKey: ['tickets', 'count', 'mine', user?.id, params],
    queryFn: () => getTickets({ assigned_to: user!.id, page_size: 1, ...params }).then((r) => r.count),
    enabled: !!user,
  });
  const active = useQuery(count({ status: 'active' })).data;
  const overdue = useQuery(count({ overdue: '1' })).data;

  const line = useTechnicianLine(active == null ? null : `${active} active${overdue ? `, ${overdue} overdue` : ''}`);
  return <>{line}</>;
}
