import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SelectionStrip } from '@/components/shared/data/SelectionStrip';
import { AssignDialog } from '@/components/shared/ticket/AssignDialog';
import { PriorityOptions } from '@/components/shared/ticket/AssignOptions';
import { useSetPriority } from '@/hooks/tickets/useSetPriority';
import { usePriorities } from '@/hooks/usePriorities';
import type { BulkResult, Ticket } from '@/types';
import { plural } from '@/utils/format';

/** What a supervisor does to ticked tickets: assign them, or set their priority. */
export function BulkBar({ jobs, onClear, onResult }: { jobs: Ticket[]; onClear: () => void; onResult: (result: BulkResult) => void }) {
  const [assigning, setAssigning] = useState(false);
  const { priorities } = usePriorities();
  const { set, busy } = useSetPriority();

  const prioritise = async (id: string) => {
    const priority = priorities.find((p) => String(p.id) === id);
    if (!priority) return;
    await set(jobs, priority);
    onClear();
  };

  return (
    <SelectionStrip count={jobs.length} onClear={onClear}>
      <Select value="" onValueChange={prioritise} disabled={busy}>
        <SelectTrigger aria-label="Set priority" className="w-36 text-ui"><SelectValue placeholder="Set priority" /></SelectTrigger>
        <SelectContent><PriorityOptions priorities={priorities} /></SelectContent>
      </Select>
      <Button onClick={() => setAssigning(true)}>Assign {plural(jobs.length, 'ticket')}</Button>
      {assigning && <AssignDialog tickets={jobs} onClose={() => setAssigning(false)} onResult={onResult} />}
    </SelectionStrip>
  );
}
