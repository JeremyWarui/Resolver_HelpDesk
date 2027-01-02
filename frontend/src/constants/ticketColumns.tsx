// Every ticket table's columns, defined once, and what each page's table shows.
// A page names its view; `DataTable` reads the rest from here.

import type { ReactNode } from 'react';
import { NONE, type RowColumn } from '@/components/shared/data/RowTable';
import { toRate } from '@/components/shared/data/groups';
import { JobStatus } from '@/components/shared/ticket/JobStatus';
import { NewComment } from '@/components/shared/ticket/NewComment';
import { Pill } from '@/components/shared/ticket/Pill';
import { RateJob } from '@/components/shared/ticket/RateJob';
import { Stars } from '@/components/shared/ticket/Stars';
import { TicketNo } from '@/components/shared/ticket/TicketNo';
import { escalatedTo } from '@/constants/tickets';
import { formatDateTime, shortDate } from '@/utils/date';
import type { Ticket, TicketsParams } from '@/types';

export type ColumnId =
  | 'job' | 'ownJob' | 'issue' | 'description' | 'trade' | 'campus' | 'building' | 'room' | 'raisedBy' | 'date'
  | 'priority' | 'technician' | 'status' | 'rate';

/** One value, the whole of it on hover where its column cuts it. */
const line = (text: string | null | undefined): ReactNode => (text ? <span title={text}>{text}</span> : NONE);
/** "Room 12" under a heading that says Room. */
const bareRoom = (where: string) => where.replace(/^room\s+(?=\S)/i, '');

export const COLUMNS: Record<ColumnId, RowColumn<Ticket>> = {
  ownJob: { header: 'Ticket No', width: 114, tight: 108, sort: 'ticket_no', phone: 'last line', cell: (t) => <TicketNo no={t.ticket_no} /> },
  job: { header: 'Ticket No', width: 114, tight: 116, sort: 'ticket_no', phone: 'last line', cell: (t) => <TicketNo no={t.ticket_no} level={escalatedTo(t)} /> },
  issue: { header: 'Issue', width: 132, tight: 112, sort: 'issue', opens: true, phone: 'top left', cell: (t) => <>{line(t.service_item)}<NewComment ticket={t} /></> },
  description: { header: 'Description', width: 98, tight: 88, className: '@max-[1050px]/page:hidden', cell: (t) => line(t.description) },
  trade: { header: 'Section', width: 82, tight: 76, sort: 'trade__name', cell: (t) => line(t.trade.name) },
  campus: { header: 'Campus', width: 80, tight: 72, cell: (t) => line(t.requester_campus.name) },
  building: {
    header: 'Building', width: 96, tight: 80, sort: 'facility__name', phone: 'low left',
    cell: (t) => <>{line(t.facility)}{t.location_detail && <span className="sm:hidden">, {t.location_detail}</span>}</>,
  },
  room: { header: 'Room/Area', width: 86, tight: 84, cell: (t) => line(bareRoom(t.location_detail)) },
  raisedBy: { header: 'Raised by', width: 84, tight: 78, sort: 'raised_by', cell: (t) => line(t.raised_by.full_name) },
  date: { header: 'Date', width: 66, tight: 60, sort: 'created_at', cell: (t) => <span title={`Raised ${formatDateTime(t.created_at)}`}>{shortDate(t.created_at)}</span> },
  priority: { header: 'Priority', width: 106, tight: 90, sort: 'priority', cell: (t) => <Pill priority={t.priority} /> },
  technician: { header: 'Assigned to', width: 118, tight: 100, sort: 'assigned_to', phone: 'low right', cell: (t) => line(t.assigned_to?.full_name) },
  status: { header: 'Status', width: 132, tight: 130, sort: 'status', phone: 'top right', cell: (t) => <JobStatus ticket={t} /> },
  rate: {
    header: 'Your rating', width: 126, phone: 'full line',
    cell: (t) => (toRate(t) ? <RateJob job={t} /> : t.rating != null ? <Stars value={t.rating} /> : <span className="max-sm:hidden">{NONE}</span>),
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

export type TicketView = 'tickets' | 'campusTickets' | 'section' | 'myTickets';

interface ViewConfig {
  columns: ColumnId[];
  /** Columns the Columns menu offers, off until turned on. */
  hidden?: ColumnId[];
  /** The tabs, the first open at the start. */
  tabs: Tab[];
  /** Pinned to the view's purpose and never cleared from the toolbar. */
  params?: Partial<TicketsParams>;
  /** The filters, grouping and columns above the table, and its rows tinted by how far they escalated. */
  overseen?: FilterId[];
}

export const VIEWS: Record<TicketView, ViewConfig> = {
  // Every ticket at one campus.
  tickets: {
    columns: ['job', 'issue', 'description', 'trade', 'building', 'room', 'raisedBy', 'date', 'priority', 'technician', 'status'],
    tabs: SUPERVISED, overseen: ['building', 'trade', 'technician'],
  },
  // Every campus.
  campusTickets: {
    columns: ['job', 'issue', 'description', 'trade', 'campus', 'building', 'room', 'raisedBy', 'date', 'technician', 'status'],
    hidden: ['priority'],
    tabs: SUPERVISED, overseen: ['campus', 'building', 'trade', 'technician'],
  },
  // A technician's trades at their campus, whoever has the job; live work first.
  section: {
    columns: ['job', 'issue', 'description', 'trade', 'building', 'room', 'raisedBy', 'date', 'technician', 'status'],
    tabs: [ACTIVE, UNASSIGNED, IN_PROGRESS, ON_HOLD, OVERDUE, DONE, ALL],
  },
  // What the account raised itself: My Tickets, and every staff role's My Requests.
  myTickets: {
    columns: ['ownJob', 'building', 'issue', 'trade', 'room', 'description', 'date', 'technician', 'status', 'rate'],
    tabs: [
      ALL, ACTIVE, TO_RATE,
      { key: 'closed', label: 'Done', params: { status: 'closed' } },
      { key: 'cancelled', label: 'Cancelled', params: { status: 'cancelled' } },
    ],
    params: { mine: 1 },
  },
};

/** The page's search box: a table's, or the dashboard's in the top bar. Ctrl K goes to it. */
export const PAGE_SEARCH_ID = 'page-search';
