import { ArrowUpCircle, Check, MessageSquare, MessagesSquare, Pause, RefreshCw, Star, Ticket, Users, Wrench, type LucideIcon } from 'lucide-react';
import type { Tone } from '@/constants/colors';
import type { AppNotification, NotificationEventType } from '@/types';

/**
 * How each notification is drawn: its icon and the tone of the tile behind it.
 *
 * Keys are exactly `Notification.EVENT_TYPES` in `apps/notifications/models.py`.
 */
const BY_EVENT: Record<NotificationEventType, { icon: LucideIcon; tone: Tone }> = {
  ticket_created:        { icon: Ticket,        tone: 'blue' },
  ticket_assigned:       { icon: Users,         tone: 'teal' },
  ticket_status_changed: { icon: RefreshCw,     tone: 'grey' },
  comment_added:         { icon: MessageSquare, tone: 'slate' },
  feedback_replied:      { icon: MessagesSquare, tone: 'blue' },
  ticket_resolved:       { icon: Check,         tone: 'green' },
  ticket_rated:          { icon: Star,          tone: 'amber' },
  ticket_escalated:      { icon: ArrowUpCircle, tone: 'red' },
};

/** A status change says where the job went: on hold, or work started. */
const BY_STATUS: Partial<Record<NonNullable<AppNotification['to_status']>, { icon: LucideIcon; tone: Tone }>> = {
  pending:     { icon: Pause,  tone: 'violet' },
  in_progress: { icon: Wrench, tone: 'amber' },
};

/** The icon and tone for one notification; an event this build does not know is a plain grey update. */
export function notificationLook(n: AppNotification): { icon: LucideIcon; tone: Tone } {
  return (n.event_type === 'ticket_status_changed' && n.to_status ? BY_STATUS[n.to_status] : undefined)
    ?? BY_EVENT[n.event_type] ?? BY_EVENT.ticket_status_changed;
}

/** The Notifications page's chips, each a server-side query. */
export const NOTIFICATION_FILTERS: { key: string; label: string; unread?: boolean; eventTypes?: readonly NotificationEventType[] }[] = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread', unread: true },
  { key: 'rate', label: 'To rate', eventTypes: ['ticket_resolved'] },
  { key: 'updates', label: 'Updates', eventTypes: ['ticket_created', 'ticket_assigned', 'ticket_status_changed', 'ticket_rated', 'comment_added', 'ticket_escalated', 'feedback_replied'] },
];
