// Every ticket table's columns, defined once, and what each page's table shows.
// A page names its view; `DataTable` reads the rest from here.

import type { ReactNode } from 'react';
import type { ColumnDef, RowData } from '@tanstack/react-table';
import { AssigneeSelect, PrioritySelect } from '@/components/shared/ticket/CellSelect';
import { JobStatus } from '@/components/shared/ticket/JobStatus';
import { Pill } from '@/components/shared/ticket/Pill';
import { RateJobs } from '@/components/shared/ticket/RateJobs';
import { RowAction } from '@/components/shared/ticket/RowAction';
import { Stars } from '@/components/shared/ticket/Stars';
import { TicketNo } from '@/components/shared/ticket/TicketNo';
import { toRate } from '@/components/shared/data/groups';
import { escalatedTo, isLive, type UpdateAction } from '@/constants/tickets';
import { dueLabel, formatDateTime, shortDate } from '@/utils/date';
import { plural } from '@/utils/format';
import type { BulkResult, Ticket, TicketsParams, UserRole } from '@/types';

/** What a row's buttons do, handed to the table by the page that owns them. */
export interface TicketActions {
  /** Opens the job's Update tab, with a move chosen. */
  onUpdate?: (ticket: Ticket, action: UpdateAction) => void;
}

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface TableMeta<TData extends RowData> {
    actions: TicketActions;
    /** Takes what assigning from a row's own dropdown did; none where the reader cannot assign. */
    onAssigned?: (result: BulkResult) => void;
    /** Rows a bulk action just changed (true) or could not (false). */
    flash: Map<number, boolean>;
  }
}

export type ColumnId =
  | 'job' | 'issue' | 'description' | 'trade' | 'campus' | 'building' | 'room' | 'raisedBy' | 'date'
  | 'priority' | 'technician' | 'status' | 'due' | 'rate' | 'action';

const NONE = <span className="text-text-muted">-</span>;
/** One value on one line, cut to its column; the whole of it shows on hover. */
const line = (text: string | null | undefined, className = ''): ReactNode =>
  (text ? <span className={`block truncate ${className}`} title={text}>{text}</span> : NONE);

/** Each column: its grid track, and the `?ordering=` field it sorts by when it sorts. */
export const COLUMNS: Record<ColumnId, ColumnDef<Ticket> & { header: string; sortField?: string; track: string }> = {
  job: {
    id: 'job', header: 'Ticket No', sortField: 'ticket_no', track: '102px',
    cell: ({ row }) => <TicketNo no={row.original.ticket_no} level={escalatedTo(row.original)} />,
  },
  issue: {
    id: 'issue', header: 'Issue', sortField: 'issue', track: 'minmax(76px,1.65fr)',
    cell: ({ row }) => line(row.original.service_item, 'font-semibold'),
  },
  description: {
    id: 'description', header: 'Description', track: 'minmax(48px,1.25fr)',
    cell: ({ row }) => line(row.original.description),
  },
  trade: {
    id: 'trade', header: 'Section', sortField: 'trade__name', track: '74px',
    cell: ({ row }) => line(row.original.trade?.name),
  },
  campus: {
    id: 'campus', header: 'Campus', track: 'minmax(56px,.9fr)',
    cell: ({ row }) => line(row.original.requester_campus?.name),
  },
  building: {
    id: 'building', header: 'Building', sortField: 'facility__name', track: 'minmax(54px,1.15fr)',
    cell: ({ row }) => line(row.original.facility),
  },
  room: {
    id: 'room', header: 'Room/Area', track: 'minmax(46px,1.2fr)',
    cell: ({ row }) => {
      const where = row.original.location_detail;
      // Under this heading "Room 12" needs only its number.
      return where ? <span className="block truncate" title={where}>{where.replace(/^room\s+(?=\S)/i, '')}</span> : NONE;
    },
  },
  raisedBy: {
    id: 'raisedBy', header: 'Raised by', sortField: 'raised_by', track: 'minmax(50px,1fr)',
    cell: ({ row }) => line(row.original.raised_by?.full_name),
  },
  date: {
    id: 'date', header: 'Date', sortField: 'created_at', track: '60px',
    cell: ({ row }) => <span className="whitespace-nowrap tabular-nums" title={`Raised ${formatDateTime(row.original.created_at)}`}>{shortDate(row.original.created_at)}</span>,
  },
  priority: {
    id: 'priority', header: 'Priority', sortField: 'priority', track: '86px',
    cell: ({ row, table }) => (table.options.meta?.onAssigned && isLive(row.original)
      ? <PrioritySelect ticket={row.original} /> : <Pill priority={row.original.priority} />),
  },
  technician: {
    id: 'technician', header: 'Assigned to', sortField: 'assigned_to', track: 'minmax(54px,1.4fr)',
    cell: ({ row, table }) => {
      const meta = table.options.meta;
      // A job a bulk action could not change names who holds it instead, in red.
      if (meta?.flash.get(row.original.id) === false) return line(row.original.assigned_to?.full_name, 'font-semibold text-pill-critical');
      if (meta?.onAssigned && isLive(row.original)) return <AssigneeSelect ticket={row.original} onResult={meta.onAssigned} />;
      return line(row.original.assigned_to?.full_name);
    },
  },
  status: {
    id: 'status', header: 'Status', sortField: 'status', track: '114px',
    cell: ({ row }) => <JobStatus ticket={row.original} compact />,
  },
  due: {
    id: 'due', header: 'Due', sortField: 'resolution_due_at', track: '110px',
    cell: ({ row }) => {
      const due = dueLabel(row.original);
      return <span className={`whitespace-nowrap tabular-nums ${due.late ? 'font-semibold text-pill-critical' : ''}`}>{due.text}</span>;
    },
  },
  rate: {
    id: 'rate', header: 'Your rating', track: '104px',
    cell: ({ row: { original: ticket } }) => {
      if (toRate(ticket)) return <span onClick={(e) => e.stopPropagation()}><RateJobs jobs={[ticket]} stars="md" /></span>;
      return ticket.rating != null ? <Stars value={ticket.rating} size="sm" /> : NONE;
    },
  },
  action: {
    id: 'action', header: 'Action', track: '80px',
    cell: ({ row, table }) => <RowAction ticket={row.original} onUpdate={table.options.meta?.actions.onUpdate} />,
  },
};

/** A tab above the table: what it narrows the list to. */
interface Tab {
  key: string;
  label: string;
  params: Partial<TicketsParams>;
}

const ALL: Tab = { key: 'all', label: 'All', params: {} };
const ACTIVE: Tab = { key: 'active', label: 'Active', params: { status: 'active' } };
const UNASSIGNED: Tab = { key: 'open', label: 'Unassigned', params: { status: 'open' } };
/** With a technician and not on hold, started or not. */
const IN_PROGRESS: Tab = { key: 'in_progress', label: 'In progress', params: { status: 'assigned,in_progress' } };
const ON_HOLD: Tab = { key: 'pending', label: 'On hold', params: { status: 'pending' } };
const OVERDUE: Tab = { key: 'overdue', label: 'Overdue', params: { overdue: '1' } };
const ESCALATED: Tab = { key: 'escalated', label: 'Escalated', params: { escalated: '1' } };
/** Resolved and waiting for stars, which only the requester gives. */
const TO_RATE: Tab = { key: 'resolved', label: 'To rate', params: { status: 'resolved' } };
const DONE: Tab = { key: 'done', label: 'Done', params: { status: 'resolved,closed' } };
const SUPERVISED = [ALL, UNASSIGNED, IN_PROGRESS, ON_HOLD, OVERDUE, ESCALATED, DONE];

/** What a table can be narrowed by, and the `/tickets/` param of each. */
export const FILTERS = { campus: 'campus', building: 'facility', trade: 'trade', technician: 'assigned_to' } as const;
export type FilterId = keyof typeof FILTERS;

/** What the rows can be gathered under, and what the server sorts by first so that a group stays together across pages. */
export type GroupBy = 'none' | 'card' | 'building' | 'section';
export const GROUPS: Record<GroupBy, { label: string; sortField?: string }> = {
  none: { label: 'Nothing' },
  card: { label: 'Job card', sortField: '-job_card' },
  building: { label: 'Building', sortField: 'facility__name,campus' },
  section: { label: 'Section', sortField: 'trade__name' },
};

export type TicketView = 'tickets' | 'campusTickets' | 'section' | 'myJobs' | 'myTickets' | 'bulkResult';

export interface ViewConfig {
  columns: ColumnId[];
  /** Columns the Columns menu offers, off until turned on. */
  hidden?: ColumnId[];
  /** The tabs, the first open at the start; none for a view with one status. */
  tabs: Tab[];
  /** Pinned to the view's purpose and never cleared from the toolbar. */
  params?: Partial<TicketsParams>;
  /** The Group by menu, and what a job card's line says when grouping by it (see GroupHeader). */
  groups?: 'counts' | 'handover' | 'campus';
  /** Rows tick for a bulk action: assigning, for a role that can assign, or working them, for the technician. */
  bulk?: 'assign' | 'work';
  /** The filter dropdowns, in order. */
  filters?: FilterId[];
  /** Escalated rows take the colour of the level they reached. */
  tintEscalated?: true;
  /** The tab an empty list offers, when it has jobs, and what the button says. */
  whenEmpty?: { tab: string; label: (count: number) => string };
  /** A line under the table. */
  note?: string;
  /** No toolbar and no search: the rows alone. */
  bare?: true;
  /** On a phone, a list of cards in place of the table. */
  phoneList?: true;
}

export const VIEWS: Record<TicketView, ViewConfig> = {
  // Every ticket the role covers.
  tickets: {
    columns: ['job', 'issue', 'description', 'trade', 'building', 'room', 'raisedBy', 'date', 'priority', 'technician', 'status'],
    tabs: SUPERVISED,
    groups: 'counts', bulk: 'assign', filters: ['building', 'trade', 'technician'], tintEscalated: true,
  },
  // The manager's list: every campus, read only.
  campusTickets: {
    columns: ['job', 'issue', 'description', 'trade', 'campus', 'building', 'room', 'raisedBy', 'date', 'technician', 'status'],
    tabs: SUPERVISED,
    groups: 'campus', filters: ['campus', 'building', 'trade', 'technician'], tintEscalated: true,
    note: 'Read only. You see every campus; the section heads assign and act.',
  },
  // A technician's trades at their campus, whoever has the job; live work first.
  section: {
    columns: ['job', 'issue', 'description', 'trade', 'building', 'room', 'raisedBy', 'date', 'technician', 'status'],
    hidden: ['priority'],
    tabs: [ACTIVE, UNASSIGNED, IN_PROGRESS, ON_HOLD, OVERDUE, DONE, ALL],
    filters: ['trade'],
  },
  // The technician's own jobs. The Available tab lists jobs nobody holds, so it drops the technician filter.
  myJobs: {
    columns: ['job', 'issue', 'description', 'building', 'room', 'raisedBy', 'date', 'status', 'action'],
    hidden: ['priority', 'due'],
    tabs: [
      { ...IN_PROGRESS, key: 'work', label: 'My work' },
      { key: 'available', label: 'Available', params: { status: 'open', assigned_to: undefined } },
      ON_HOLD, ESCALATED, DONE, ALL,
    ],
    groups: 'handover', bulk: 'work', phoneList: true,
    whenEmpty: { tab: 'available', label: (n) => `See ${plural(n, 'available job')}` },
  },
  // What the account raised itself: My Tickets, and every staff role's My Requests.
  myTickets: {
    columns: ['job', 'building', 'issue', 'trade', 'room', 'description', 'date', 'technician', 'status', 'rate'],
    tabs: [
      ALL, ACTIVE, TO_RATE,
      { key: 'closed', label: 'Done', params: { status: 'closed' } },
      { key: 'cancelled', label: 'Cancelled', params: { status: 'cancelled' } },
    ],
    params: { mine: 1 },
  },
  // The jobs a bulk action changed, for its visual test.
  bulkResult: {
    columns: ['job', 'issue', 'building', 'room', 'technician', 'status'],
    tabs: [],
    bare: true,
  },
};

/** The ticket table's search box. Ctrl K goes to it, and the top bar hides its own beside one. */
export const TICKET_SEARCH_ID = 'ticket-search';

/** Priority is on by default for the HOS, who sets it. */
export const seesPriority = (role: UserRole | null): boolean => role === 'hos';
