// Every ticket table's columns, defined once, and what each page's table shows.
// A page names its view; `DataTable` reads the rest from here.

import type { ColumnDef, RowData } from '@tanstack/react-table';
import { Pill } from '@/components/shared/ticket/Pill';
import { JobStatus } from '@/components/shared/ticket/JobStatus';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { Stars } from '@/components/shared/ticket/Stars';
import { RateJobs } from '@/components/shared/ticket/RateJobs';
import { JobMenu } from '@/components/shared/ticket/JobMenu';
import { placeOf } from '@/components/shared/data/groups';
import { ESCALATION_LEVEL } from '@/constants/roles';
import { escalatedTo, type UpdateAction } from '@/constants/tickets';
import { dueLabel, formatDate, formatDateTime } from '@/utils/date';
import { plural } from '@/utils/format';
import type { Ticket, TicketsParams, UserRole } from '@/types';

/** What a row's buttons do, handed to the table by the page that owns them. */
export interface TicketActions {
  /** Opens the job's panel with an update chosen, from the row's menu. */
  onUpdate?: (ticket: Ticket, action: UpdateAction) => void;
}

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface TableMeta<TData extends RowData> {
    actions: TicketActions;
    /** Rows a bulk action just changed (true) or could not (false). */
    flash: Map<number, boolean>;
    /** Escalated rows are coloured, so the job says who it went to. */
    tint: boolean;
  }
}

export type ColumnId =
  | 'job' | 'issue' | 'trade' | 'where' | 'priority' | 'status' | 'technician' | 'age'
  | 'raisedBy' | 'rate' | 'due' | 'menu' | 'campus';

const muted = (text: string) => <span className="text-text-muted">{text}</span>;

/** Each column: its grid track, and the `?ordering=` field it sorts by when it sorts. */
export const COLUMNS: Record<ColumnId, ColumnDef<Ticket> & { sortField?: string; track: string }> = {
  job: {
    id: 'job', header: 'Job', sortField: 'ticket_no', track: '110px',
    cell: ({ row, table }) => {
      const level = table.options.meta?.tint ? escalatedTo(row.original) : null;
      return (
        <span className="flex flex-col whitespace-nowrap">
          <span className="font-mono text-xs text-text-body">{row.original.ticket_no}</span>
          {level && <span className="text-micro font-semibold text-text-label">Escalated to {ESCALATION_LEVEL[level].short}</span>}
        </span>
      );
    },
  },
  issue: {
    id: 'issue', header: 'Issue', track: 'minmax(90px,1fr)',
    cell: ({ row }) => {
      const text = row.original.service_item;
      return <span className="block truncate font-medium" title={text}>{text}</span>;
    },
  },
  trade: {
    id: 'trade', header: 'Section', sortField: 'trade__name', track: '88px',
    cell: ({ row }) => <TradeBadge code={row.original.trade?.code} name={row.original.trade?.name} />,
  },
  campus: {
    id: 'campus', header: 'Campus', track: '110px',
    cell: ({ row }) => <span className="block truncate">{row.original.requester_campus?.name}</span>,
  },
  where: {
    id: 'where', header: 'Where', track: 'minmax(90px,1fr)',
    cell: ({ row }) => {
      const text = placeOf(row.original);
      return text ? <span className="block truncate text-text-body" title={text}>{text}</span> : muted('—');
    },
  },
  priority: {
    id: 'priority', header: 'Priority', track: '68px',
    cell: ({ row }) => <Pill priority={row.original.priority} />,
  },
  status: {
    id: 'status', header: 'Status', sortField: 'status', track: '168px',
    // A view with a Due column says the lateness there.
    cell: ({ row, table }) => <JobStatus ticket={row.original} late={!table.getAllLeafColumns().some((c) => c.id === 'due')} />,
  },
  technician: {
    id: 'technician', header: 'Technician', track: 'minmax(120px,150px)',
    cell: ({ row, table }) => {
      const who = row.original.assigned_to?.full_name;
      // A job a bulk action could not change names who holds it instead, in red.
      const lost = table.options.meta?.flash.get(row.original.id) === false;
      return who ? <span title={who} className={`block truncate ${lost ? 'font-semibold text-pill-critical' : ''}`}>{who}</span> : muted('Unassigned');
    },
  },
  age: {
    id: 'age', header: 'Raised', sortField: '-created_at', track: '86px',
    cell: ({ row }) => <span className="block truncate tabular-nums text-text-muted" title={formatDateTime(row.original.created_at)}>{formatDate(row.original.created_at, true)}</span>,
  },
  due: {
    id: 'due', header: 'Due', sortField: 'resolution_due_at', track: '120px',
    cell: ({ row }) => {
      const due = dueLabel(row.original);
      return due.late ? <span className="font-semibold tabular-nums text-pill-critical">{due.text}</span> : <span className="tabular-nums text-text-body">{due.text}</span>;
    },
  },
  menu: {
    id: 'menu', header: () => <span className="sr-only">Actions</span>, track: '32px',
    cell: ({ row, table }) => <JobMenu ticket={row.original} onUpdate={table.options.meta?.actions.onUpdate} />,
  },
  raisedBy: {
    id: 'raisedBy', header: 'Raised by', track: '150px',
    cell: ({ row }) => <span className="block truncate">{row.original.raised_by?.full_name ?? '—'}</span>,
  },
  rate: {
    id: 'rate', header: 'Technician or rating', track: '150px',
    cell: ({ row }) => {
      const ticket = row.original;
      if (ticket.status === 'resolved' && ticket.rating == null) {
        return (
          <span onClick={(e) => e.stopPropagation()}>
            <RateJobs jobs={[ticket]} stars="md" />
          </span>
        );
      }
      if (ticket.rating != null) return <Stars value={ticket.rating} size="sm" />;
      return muted(ticket.assigned_to?.full_name ?? (ticket.status === 'cancelled' ? '—' : 'Waiting'));
    },
  },
};

/** A status chip above the table: what it narrows the list to. */
interface Chip {
  key: string;
  label: string;
  params: Partial<TicketsParams>;
  /** The roles that see it; every role without. */
  roles?: readonly UserRole[];
}

const ALL: Chip = { key: 'all', label: 'All', params: {} };
/** What the sidebar's Tickets badge counts. */
const FOR_YOU: Chip = { key: 'waiting', label: 'For you', params: { waiting: '1' }, roles: ['hos', 'hod'] };
const UNASSIGNED: Chip = { key: 'open', label: 'Unassigned', params: { status: 'open' } };
const IN_PROGRESS: Chip = { key: 'in_progress', label: 'In progress', params: { status: 'in_progress' } };
const ON_HOLD: Chip = { key: 'pending', label: 'On hold', params: { status: 'pending' } };
const OVERDUE: Chip = { key: 'overdue', label: 'Overdue', params: { overdue: '1' } };
const ESCALATED: Chip = { key: 'escalated', label: 'Escalated', params: { escalated: '1' } };
const RESOLVED: Chip = { key: 'resolved', label: 'Resolved', params: { status: 'resolved' } };

export type TicketView = 'tickets' | 'campusTickets' | 'section' | 'myJobs' | 'myTickets' | 'bulkResult';

export interface ViewConfig {
  columns: ColumnId[];
  /** Columns the Columns menu offers, off until turned on. */
  hidden?: ColumnId[];
  /** Status chips, the first chosen at the start; none for a view with one status. */
  chips: Chip[];
  /** Pinned to the view's purpose and never cleared from the toolbar. */
  params?: Partial<TicketsParams>;
  /** How rows group under their job card; the header line differs per mode (see GroupHeader). */
  groups?: 'counts' | 'handover' | 'campus' | 'own';
  /** Rows tick for a bulk action: assigning, for a role that can assign, or working them, for the technician. */
  bulk?: 'assign' | 'work';
  /** The trade dropdown: off where every row is already one person's. */
  tradeFilter?: true;
  /** The campus dropdown, for a role that reads every campus. */
  campusFilter?: true;
  /** Escalated rows take the colour of the level they reached, and say it under the job's number. */
  tintEscalated?: true;
  /** The chip an empty list offers, when it has jobs, and what the button says. */
  whenEmpty?: { chip: string; label: (count: number) => string };
  /** A line under the table. */
  note?: string;
  /** No toolbar: the rows alone. */
  bare?: true;
  /** On a phone, the chips alone above a list of cards in place of the table. */
  phoneList?: true;
  /** A search box with this placeholder, in place of the grouping and column menus. */
  search?: string;
}

export const VIEWS: Record<TicketView, ViewConfig> = {
  // Every ticket the role covers.
  tickets: {
    columns: ['job', 'issue', 'trade', 'where', 'priority', 'status', 'technician', 'age'],
    hidden: ['raisedBy'],
    // Resolved is what waits for the requester's rating; the Ratings page links to it.
    chips: [ALL, FOR_YOU, UNASSIGNED, IN_PROGRESS, ON_HOLD, OVERDUE, ESCALATED, RESOLVED],
    groups: 'counts', bulk: 'assign', tradeFilter: true, tintEscalated: true,
  },
  // The manager's list: every campus, read only.
  campusTickets: {
    columns: ['job', 'issue', 'trade', 'campus', 'where', 'status', 'technician', 'age'],
    chips: [{ key: 'active', label: 'All live', params: { status: 'active' } }, UNASSIGNED, ON_HOLD, OVERDUE, ESCALATED],
    groups: 'campus', tradeFilter: true, campusFilter: true, tintEscalated: true,
    note: 'Read only. You see every campus; the section heads assign and act.',
  },
  // A technician's trades at their campus, whoever has the job; live work first.
  section: {
    columns: ['job', 'issue', 'trade', 'where', 'priority', 'status', 'technician', 'age'],
    chips: [{ key: 'active', label: 'Active', params: { status: 'active' } }, UNASSIGNED, IN_PROGRESS, ON_HOLD, OVERDUE, ALL],
    tradeFilter: true,
  },
  // The technician's own jobs. The Available chip lists jobs nobody holds, so it drops the technician filter.
  myJobs: {
    columns: ['job', 'issue', 'where', 'priority', 'status', 'due', 'menu'],
    chips: [
      { key: 'active', label: 'Active', params: { status: 'active' } },
      { key: 'available', label: 'Available', params: { status: 'open', assigned_to: undefined } },
      ON_HOLD,
      ESCALATED,
      { key: 'all', label: 'All my jobs', params: {} },
    ],
    groups: 'handover', bulk: 'work', phoneList: true,
    whenEmpty: { chip: 'available', label: (n) => `See ${plural(n, 'available job')}` },
  },
  // What the account raised itself: My Tickets, and every staff role's My Requests.
  myTickets: {
    columns: ['job', 'issue', 'where', 'trade', 'status', 'rate'],
    groups: 'own',
    chips: [
      ALL,
      { key: 'active', label: 'Active', params: { status: 'active' } },
      { key: 'resolved', label: 'To rate', params: { status: 'resolved' } },
      { key: 'closed', label: 'Done', params: { status: 'closed' } },
      { key: 'cancelled', label: 'Cancelled', params: { status: 'cancelled' } },
    ],
    params: { mine: 1 },
    search: 'Search issue, place or number',
  },
  // The jobs a bulk action changed, for its visual test.
  bulkResult: {
    columns: ['job', 'issue', 'where', 'status', 'technician'],
    chips: [],
    bare: true,
  },
};

/** Priority is on by default for the two roles who act on it: the HOS sets it, and the technician works by it. */
export function seesPriority(role: UserRole | null): boolean {
  return role === 'hos' || role === 'technician';
}
