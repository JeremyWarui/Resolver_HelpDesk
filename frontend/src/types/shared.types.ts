import type { ReactNode } from 'react';
import type { Ticket } from './ticket.types';

// Types shared by the component layer: permissions, filter pills and the
// notification feed.

/**
 * What a role may do to a ticket it can already see. Guards the buttons on the
 * ticket detail; the API is the authoritative layer.
 *
 * Actions only. Which *sections* a role reaches is `ROLE_NAV`.
 */
export interface PermissionMap {
  canAssignTicket: boolean;
  canReopenTicket: boolean;
}
    // A technician's trades at their campus — who has each, and when it is due

export interface FilterPill {
  key: string;
  label: ReactNode;
  /** How many the chip would show, when the page knows. */
  count?: number;
  /** Amber while not chosen: rows waiting on someone, such as a catalogue's problems to review. */
  warn?: true;
}

/** Mirrors `SystemFeedback.CATEGORIES`. */
export type SystemFeedbackCategory = 'idea' | 'problem' | 'praise' | 'question';

/** Mirrors `SystemFeedback.STATUSES`: new until answered, or closed without a reply. */
export type SystemFeedbackStatus = 'new' | 'answered' | 'closed';

/** Mirrors SystemFeedbackSerializer. The author fields are the admin's read. */
export interface SystemFeedbackEntry {
  id: number;
  category: SystemFeedbackCategory;
  message: string;
  page: string;
  device: 'phone' | 'computer' | '';
  /** A signed link to the screenshot sent with it, or null. */
  screenshot_url: string | null;
  status: SystemFeedbackStatus;
  reply: string;
  replied_at: string | null;
  created_at: string;
  author_name: string;
  author_role: string;
  author_campus: string | null;
}

/** Mirrors `Notification.EVENT_TYPES`. */
export type NotificationEventType =
  | 'ticket_created'
  | 'ticket_assigned'
  | 'ticket_status_changed'
  | 'comment_added'
  | 'feedback_replied'
  | 'ticket_resolved'
  | 'ticket_escalated';

export interface AppNotification {
  id: number;
  event_type: NotificationEventType;
  title: string;
  body: string;
  ticket_id: number | null;
  /** Who acted; null for a message nobody sent, such as an escalation. */
  actor_name: string | null;
  /** What they wrote: a handover, progress, hold or resolution note, or a
   *  comment. Empty when they wrote nothing. */
  note: string;
  read: boolean;
  created_at: string;
  /** Where a status change moved the job, which picks the card's icon. */
  to_status: Ticket['status'] | null;
  /** The job card the message is about, and a line per job when it covers more than one. */
  card_no: string | null;
  jobs: NotificationJob[];
  /** How many of a resolved message's jobs still wait for the reader's rating. */
  to_rate: number;
}

/** One job a card's message is about: "/1 Leaking tap, Room 12 · “Replaced the washer.”" */
export interface NotificationJob {
  /** The number after the card's slash, "/1". */
  no: string;
  item: string;
  where: string;
  /** What was written with the update, if anything. */
  note: string;
}

