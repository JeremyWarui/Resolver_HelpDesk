import { Button } from '@/components/ui/button';
import { Popup } from '@/components/layout/Popup';
import { JobRows } from '@/components/shared/ticket/JobRows';
import { useTickets } from '@/hooks/tickets/useTickets';

/** The unfinished jobs of someone who no longer does them, each to be given to somebody else. */
export function LeftBehindPanel({ userId, name, onClose }: { userId: number; name: string; onClose: () => void }) {
  const { tickets, loading } = useTickets({ assigned_to: userId, status: 'active', ordering: 'resolution_due_at', page_size: 100 });
  return (
    <Popup title="Jobs left behind" sub={`Still with ${name}`} onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}>
      <JobRows jobs={tickets} give empty={loading ? 'Loading…' : 'Every job has someone.'} />
    </Popup>
  );
}
