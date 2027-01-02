import { Columns, Stack } from '@/components/layout/Columns';
import { PageBody } from '@/components/layout/PageHeader';
import { Figures } from '@/components/shared/data/Figures';
import { Panel, PanelEmpty } from '@/components/shared/data/Panel';
import { RowTable, type RowColumn } from '@/components/shared/data/RowTable';
import { Idle, LoadFailed, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { NewComment } from '@/components/shared/ticket/NewComment';
import { Pill } from '@/components/shared/ticket/Pill';
import { RowAction } from '@/components/shared/ticket/RowAction';
import { TicketNo } from '@/components/shared/ticket/TicketNo';
import { Flagged } from '@/components/shared/data/FigureTable';
import { useTickets } from '@/hooks/tickets/useTickets';
import { joined } from '@/hooks/load';
import { useOverview } from '@/hooks/useAnalytics';
import { useAuthStore } from '@/stores/authStore';
import type { Ticket } from '@/types';
import { dueLabel } from '@/utils/date';
import { formatRating, plural, roundPct } from '@/utils/format';

type Open = (id: number, list?: number[]) => void;

/** The jobs the technician holds, soonest due first and the ones on hold last. */
function useMyJobs() {
  const me = useAuthStore((s) => s.user?.id);
  const { tickets, loading, failed, retry } = useTickets({ assigned_to: me, status: 'active', ordering: 'resolution_due_at', page_size: 100 }, me != null);
  const held = (t: Ticket) => t.status === 'pending';
  return { jobs: [...tickets.filter((t) => !held(t)), ...tickets.filter(held)], loading, failed, retry };
}

/** "Plumbing, Nairobi": what the technician covers, and where. */
export function useTechnicianPost() {
  const user = useAuthStore((s) => s.user);
  const sections = user?.trade_names.join(' and ') ?? '';
  return { sections, campus: user?.home_campus_name ?? '', post: [sections, user?.home_campus_name].filter(Boolean).join(', ') };
}

/** "Plumbing, Nairobi. 2 jobs overdue". */
export function MyJobsLine() {
  const { jobs } = useMyJobs();
  const late = jobs.filter((t) => t.is_breaching).length;
  return <>{useTechnicianPost().post}{jobs.length > 0 && `. ${plural(late, 'job')} overdue`}</>;
}

/** The technician's first page: the week in figures, their jobs with the next step on each, and the jobs free to claim. */
export default function MyJobs({ onOpen }: { onOpen: Open }) {
  const { jobs, ...mine } = useMyJobs();
  const free = useTickets({ status: 'open', ordering: 'resolution_due_at', page_size: 50 });
  const { data } = useOverview({ days: 7 });
  const { sections, campus } = useTechnicianPost();
  const { loading, failed, retry } = joined(mine, free);
  const late = jobs.filter((t) => t.is_breaching).length;
  const week = data?.totals;
  const open = (t: Ticket) => onOpen(t.id, jobs.map((j) => j.id));

  const columns: RowColumn<Ticket>[] = [
    { header: 'Ticket No', className: '@max-[780px]/page:hidden', cell: (t) => <TicketNo no={t.ticket_no} /> },
    { header: 'Issue', opens: true, phone: 'top left', cell: (t) => <>{t.service_item}<NewComment ticket={t} /></> },
    { header: 'Building', phone: 'low left', cell: (t) => <>{t.facility}{t.location_detail && <span className="sm:hidden">, {t.location_detail}</span>}</> },
    { header: 'Room', className: 'sm:min-w-20', cell: (t) => t.location_detail || '-' },
    { header: 'Raised by', className: '@max-[1000px]/page:hidden', cell: (t) => t.raised_by.full_name },
    { header: 'Due', phone: 'low right', cell: (t) => { const due = dueLabel(t); return <Flagged bad={due.late}>{due.text}</Flagged>; } },
    { header: 'Status', phone: 'top right', cell: (t) => <Pill tone={t.status} className="sm:text-ui" /> },
    { header: 'Action', phone: 'full line', cell: (t) => <RowAction ticket={t} onOpen={open} className="max-sm:h-10.5 max-sm:w-full" /> },
  ];

  const figures = (
    <Figures figures={[
      { label: 'Overdue', value: loading || failed ? '-' : late, small: 'now', alert: late > 0 },
      { label: 'Resolved', value: week?.settled ?? '-', small: 'last 7 days' },
      { label: 'On time', value: roundPct(week?.resolution_sla_pct), small: 'last 7 days' },
      { label: 'Rating', value: formatRating(week?.rating_avg), small: 'last 7 days' },
    ]} />
  );
  if (loading) return <PageBody>{figures}<SkeletonRows label="Loading your jobs…" /></PageBody>;
  if (failed) return <PageBody>{figures}<LoadFailed title="Could not load your jobs" retry={retry} /></PageBody>;
  if (!jobs.length && !free.tickets.length) {
    return <PageBody>{figures}<Idle title="All done" body={`There are no ${sections.toLowerCase()} jobs at ${campus} right now. A new one will show here.`} /></PageBody>;
  }
  return (
    <PageBody>
      {figures}
      <Columns shape="jobs">
        <Stack>
          {jobs.length ? (
            <Panel title="My jobs" right={`${plural(jobs.length, 'job')}, soonest first`}>
              <RowTable label="My jobs" look="card" columns={columns} rows={jobs} rowKey={(t) => t.id} onOpen={open} />
            </Panel>
          ) : <Idle title="You have no jobs" body="Claim a free job, or wait for the HOS to give you one." />}
        </Stack>
        <FreeJobs jobs={free.tickets} count={free.totalTickets} onOpen={onOpen} />
      </Columns>
    </PageBody>
  );
}

/** The open jobs nobody has in the technician's sections. */
function FreeJobs({ jobs, count, onOpen }: { jobs: Ticket[]; count: number; onOpen: Open }) {
  const columns: RowColumn<Ticket>[] = [
    { header: 'Ticket No', phone: 'low left', cell: (t) => <TicketNo no={t.ticket_no} /> },
    { header: 'Issue', opens: true, phone: 'top left', cell: (t) => t.service_item },
    { header: 'Action', className: 'max-sm:row-span-2', phone: 'top right', cell: (t) => <RowAction ticket={t} onOpen={() => onOpen(t.id)} /> },
  ];
  return (
    <Panel title="Free to claim" right={String(count)}>
      {jobs.length ? <RowTable label="Free to claim" look="card" columns={columns} rows={jobs} rowKey={(t) => t.id} onOpen={(t) => onOpen(t.id)} />
        : <PanelEmpty>No free jobs right now.</PanelEmpty>}
    </Panel>
  );
}
