// Every ticket table's columns, defined once, and what each page's table shows.
// A page names its view; `DataTable` reads the rest from here.

import type { ColumnDef, RowData } from '@tanstack/react-table';
import { Play, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Pill } from '@/components/shared/ticket/Pill';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { Stars } from '@/components/shared/ticket/Stars';
import { RateJobs } from '@/components/shared/ticket/RateJobs';
import { JobMenu } from '@/components/shared/ticket/JobMenu';
import type { UpdateAction } from '@/constants/tickets';
import { age, dueLabel } from '@/utils/date';
import type { Ticket, TicketsParams, UserRole } from '@/types';

/** What a row's buttons do, handed to the table by the page that owns them. */
export interface TicketActions {
  /** Rates a resolved job, which closes it. */
  onResume?: (ticket: Ticket) => void;
  onChangeReason?: (ticket: Ticket) => void;
  /** Opens the job's panel with an update chosen, from the row's menu. */
  onUpdate?: (ticket: Ticket, action: UpdateAction) => void;
}

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface TableMeta<TData extends RowData> {
    actions: TicketActions;
    /** Rows a bulk action just changed (true) or could not (false). */
    flash: Map<number, boolean>;
  }
}

export type ColumnId =
  | 'job' | 'issue' | 'trade' | 'where' | 'priority' | 'status' | 'technician' | 'age'
  | 'raisedBy' | 'reason' | 'heldFor' | 'resume' | 'rate' | 'due' | 'menu' | 'campus';

/** Live work past its target reads Overdue in place of its status. */
const isOverdue = (t: Ticket) => !!t.is_breaching && t.status !== 'pending' && t.status !== 'resolved' && t.status !== 'closed';

const muted = (text: string) => <span className="text-text-muted">{text}</span>;

/** Each column: its grid track, and the `?ordering=` field it sorts by when it sorts. */
export const COLUMNS: Record<ColumnId, ColumnDef<Ticket> & { sortField?: string; track: string }> = {
  job: {
    id: 'job', header: 'Job', sortField: 'ticket_no', track: '150px',
    cell: ({ row }) => <span className="font-mono text-xs text-text-body">{row.original.ticket_no}</span>,
  },
  issue: {
    id: 'issue', header: 'Issue', track: 'minmax(0,1.2fr)',
    cell: ({ row }) => {
      const text = row.original.service_item?.name ?? row.original.description;
      return <span className="block truncate font-medium" title={text}>{text}</span>;
    },
  },
  trade: {
    id: 'trade', header: 'Trade', sortField: 'trade__name', track: '120px',
    cell: ({ row }) => <TradeBadge code={row.original.trade?.code} name={row.original.trade?.name} />,
  },
  campus: {
    id: 'campus', header: 'Campus', track: '110px',
    cell: ({ row }) => <span className="block truncate">{row.original.requester_campus?.name}</span>,
  },
  where: {
    id: 'where', header: 'Where', track: 'minmax(0,1fr)',
    cell: ({ row }) => {
      const { facility, location_detail } = row.original;
      const text = [facility, location_detail].filter(Boolean).join(' · ');
      return text ? <span className="block truncate text-text-body" title={text}>{text}</span> : muted('—');
    },
  },
  priority: {
    id: 'priority', header: 'Priority', track: '90px',
    cell: ({ row }) => <Pill priority={row.original.priority} />,
  },
  status: {
    id: 'status', header: 'Status', sortField: 'status', track: '110px',
    cell: ({ row }) => <Pill tone={isOverdue(row.original) ? 'overdue' : row.original.status} />,
  },
  technician: {
    id: 'technician', header: 'Technician', track: '150px',
    cell: ({ row, table }) => {
      const who = row.original.assigned_to?.full_name;
      // A job a bulk action could not change names who holds it instead, in red.
      const lost = table.options.meta?.flash.get(row.original.id) === false;
      return who ? <span className={`block truncate ${lost ? 'font-semibold text-pill-critical' : ''}`}>{who}</span> : muted('Unassigned');
    },
  },
  age: {
    id: 'age', header: 'Age', sortField: '-created_at', track: '96px',
    cell: ({ row }) => <span className="tabular-nums text-text-muted" title={new Date(row.original.created_at).toLocaleString()}>{age(row.original.created_at)}</span>,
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
  reason: {
    id: 'reason', header: 'Reason', track: 'minmax(0,1.2fr)',
    cell: ({ row }) => (
      <span className="block min-w-0">
        <span className="block font-medium">{row.original.pending_reason_display ?? '—'}</span>
        {row.original.pending_reason_note && (
          <span className="block truncate text-xs text-text-muted" title={row.original.pending_reason_note}>{row.original.pending_reason_note}</span>
        )}
      </span>
    ),
  },
  heldFor: {
    id: 'heldFor', header: 'On hold for', track: '110px',
    cell: ({ row }) => {
      const pausedAt = row.original.paused_at;
      if (!pausedAt) return muted('—');
      const days = Math.floor((Date.now() - new Date(pausedAt).getTime()) / 86_400_000);
      // The colour deepens with age and always sits beside the number.
      const tone = days >= 30 ? 'text-pill-overdue' : days >= 7 ? 'text-pill-progress' : 'text-text';
      return <span className={`font-medium tabular-nums ${tone}`}>{days === 0 ? 'Today' : days === 1 ? '1 day' : `${days} days`}</span>;
    },
  },
  resume: {
    id: 'resume', header: () => <span className="sr-only">Actions</span>, track: '160px',
    cell: ({ row, table }) => {
      const { onResume, onChangeReason } = table.options.meta?.actions ?? {};
      return (
        <span className="flex items-center gap-1.5">
          <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); onResume?.(row.original); }}>
            <Play />Resume
          </Button>
          <Button variant="ghost" size="sm" title="Still blocked, but for a different reason" aria-label="Change the reason"
            onClick={(e) => { e.stopPropagation(); onChangeReason?.(row.original); }}>
            <RefreshCw />
          </Button>
        </span>
      );
    },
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
export interface Chip {
  key: string;
  label: string;
  params: Partial<TicketsParams>;
}

const ALL: Chip = { key: 'all', label: 'All', params: {} };
const UNASSIGNED: Chip = { key: 'open', label: 'Unassigned', params: { status: 'open' } };
const IN_PROGRESS: Chip = { key: 'in_progress', label: 'In progress', params: { status: 'in_progress' } };
const ON_HOLD: Chip = { key: 'pending', label: 'On hold', params: { status: 'pending' } };
const OVERDUE: Chip = { key: 'overdue', label: 'Overdue', params: { overdue: '1' } };
const RESOLVED: Chip = { key: 'resolved', label: 'Resolved', params: { status: 'resolved' } };

export type TicketView = 'tickets' | 'campusTickets' | 'section' | 'myJobs' | 'myTickets' | 'pending' | 'escalated' | 'bulkResult';

export interface ViewConfig {
  columns: ColumnId[];
  /** Columns the Columns menu offers, off until turned on. */
  hidden?: ColumnId[];
  /** Status chips, the first chosen at the start; none for a view with one status. */
  chips: Chip[];
  /** Pinned to the view's purpose and never cleared from the toolbar. */
  params?: Partial<TicketsParams>;
  /** Rows group under their job card; the header says the card's size, the requester and the HOS's words, the requester and the campus, or on the reader's own list when it was raised and its size, three rows a card. */
  groups?: 'counts' | 'handover' | 'campus' | 'own';
  /** Rows tick for a bulk action: assigning, for a role that can assign, or working them, for the technician. */
  bulk?: 'assign' | 'work';
  /** The trade dropdown: off where every row is already one person's. */
  tradeFilter?: true;
  /** The campus dropdown, for a role that reads every campus. */
  campusFilter?: true;
  /** A line under the table. */
  note?: string;
  /** A row needing attention, tinted. */
  tint?: (ticket: Ticket) => string | undefined;
  /** No toolbar: the rows alone. */
  bare?: true;
  /** On a phone, the chips alone above a list of cards in place of the table. */
  phoneList?: true;
  /** A search box with this placeholder, in place of the grouping and column menus. */
  search?: string;
}

export const VIEWS: Record<TicketView, ViewConfig> = {
  // Every ticket in the role's scope: S1.
  tickets: {
    columns: ['job', 'issue', 'trade', 'where', 'priority', 'status', 'technician', 'age'],
    hidden: ['raisedBy'],
    // Resolved is what waits for the requester's rating; the Ratings page links to it.
    chips: [ALL, UNASSIGNED, IN_PROGRESS, ON_HOLD, OVERDUE, RESOLVED],
    groups: 'counts', bulk: 'assign', tradeFilter: true,
  },
  // Every campus, read only: the manager's A4. Nothing ticks and nothing opens.
  campusTickets: {
    columns: ['job', 'issue', 'trade', 'campus', 'where', 'status', 'technician', 'age'],
    chips: [{ key: 'active', label: 'All live', params: { status: 'active' } }, UNASSIGNED, ON_HOLD, OVERDUE],
    groups: 'campus', tradeFilter: true, campusFilter: true,
    note: 'Read only. You see every campus; the section heads assign and act.',
  },
  // A technician's trades at their campus, whoever has the job; live work first.
  section: {
    columns: ['job', 'issue', 'trade', 'where', 'priority', 'status', 'technician', 'age'],
    chips: [{ key: 'active', label: 'Active', params: { status: 'active' } }, UNASSIGNED, IN_PROGRESS, ON_HOLD, OVERDUE, ALL],
    tradeFilter: true,
  },
  // The technician's own work, the page pinning it to them; Available alone
  // lists jobs nobody holds, so it unpins the assignee: S3, S4.
  myJobs: {
    columns: ['job', 'issue', 'where', 'priority', 'status', 'due', 'menu'],
    chips: [
      { key: 'active', label: 'Active', params: { status: 'active' } },
      { key: 'available', label: 'Available', params: { status: 'open', assigned_to: undefined } },
      ON_HOLD,
      { key: 'escalated', label: 'Escalated', params: { escalated: '1' } },
      { key: 'all', label: 'All my jobs', params: {} },
    ],
    groups: 'handover', bulk: 'work', phoneList: true,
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
  // Everything on hold says the same status, so the reason and how long take its place.
  pending: {
    columns: ['job', 'issue', 'trade', 'where', 'reason', 'heldFor', 'technician', 'resume'],
    chips: [],
    params: { status: 'pending' },
    tint: (t) => ((Date.now() - new Date(t.paused_at ?? Date.now()).getTime()) / 86_400_000 >= 30 ? 'bg-pill-overdue-bg/40' : undefined),
  },
  escalated: {
    columns: ['job', 'issue', 'trade', 'where', 'priority', 'status', 'technician', 'age'],
    chips: [],
    params: { escalated: '1' },
    tint: (t) => (t.is_breaching ? 'bg-pill-overdue-bg/40' : undefined),
  },
  // The jobs a bulk action just touched, as R6 draws them under its result.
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
