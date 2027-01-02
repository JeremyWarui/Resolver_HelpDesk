import { toast } from 'sonner';
import { PanelEmpty, PanelRow } from '@/components/shared/data/Panel';
import { Flagged } from '@/components/shared/data/FigureTable';
import { BoxedRows } from '@/components/layout/Popup';
import { AssigneeSelect } from '@/components/shared/ticket/CellSelect';
import { Pill } from '@/components/shared/ticket/Pill';
import { placeOf } from '@/components/shared/data/groups';
import type { BulkResult, Ticket } from '@/types';

/** Jobs listed in a record's panel, each with its status, or with who does it when they can be handed on. */
export function JobRows({ jobs, give, sub = placeOf, empty }: {
  jobs: Ticket[];
  /** Each job has a dropdown that gives it to someone else. */
  give?: boolean;
  /** The line under a job's issue; where it is, when not given. */
  sub?: (job: Ticket) => string;
  empty: string;
}) {
  const say = ({ jobs: [job] }: BulkResult) => (job.ok ? toast.success(`${job.ticket_no} is now with ${job.assignee.full_name}.`) : toast.error(job.reason));
  return (
    <BoxedRows>
      {jobs.map((t) => (
        <PanelRow key={t.id} title={t.service_item}
          sub={<>{sub(t)}{t.is_breaching && <>, <Flagged bad>overdue</Flagged></>}</>}
          right={give ? <AssigneeSelect ticket={t} onResult={say} className="mx-0 w-42 justify-between border-control-border bg-card text-sm" /> : <Pill tone={t.status} />} />
      ))}
      {jobs.length === 0 && <PanelEmpty>{empty}</PanelEmpty>}
    </BoxedRows>
  );
}
