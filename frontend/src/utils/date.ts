import type { Bucket, Ticket } from '@/types';
import { isDone } from '@/constants/tickets';
import { plural } from '@/utils/format';

const DAY = 86_400_000;

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** "14:30": a time of day, 24-hour. */
function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** "25 Nov", or "25 Nov 2025" from eleven months back, when a day alone could be either year's, or when `withYear` asks for it. */
export function formatDate(iso: string, withYear = false): string {
  const d = new Date(iso);
  const recent = !withYear && Math.abs(Date.now() - d.getTime()) < 335 * DAY;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(recent ? {} : { year: 'numeric' }) });
}

/** "25 Nov", or "Nov 2025" from eleven months back, when a day alone could be either year's: a date in a narrow column. */
export function shortDate(iso: string, now: number = Date.now()): string {
  const d = new Date(iso);
  return d.toLocaleDateString('en-GB', now - d.getTime() > 335 * DAY ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });
}

/** "25 Nov, 14:30": a moment with its day. */
export function formatDateTime(iso: string): string {
  return `${formatDate(iso)}, ${formatTime(iso)}`;
}

/** A length of time: "40m", "2h 15m" or "3d 4h". Matches `duration` in `analytics/report_format.py`. */
export function duration(seconds: number | null | undefined): string {
  if (seconds == null) return '-';
  const minutes = Math.max(0, Math.round(seconds / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  if (h < 24) return m ? `${h}h ${m}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
}

/** A length of time in words: "30 minutes", "12 hours" or "1 day 6 hours". */
export function inWords(minutes: number): string {
  const parts = [[Math.floor(minutes / 1440), 'day'], [Math.floor((minutes % 1440) / 60), 'hour'], [minutes % 60, 'minute']] as const;
  return parts.flatMap(([n, unit]) => (n ? [plural(n, unit)] : [])).join(' ');
}

/** A chart's label for one bar: "Nov" for a month, or the day a day or a week starts, "19 Nov". */
export function bucketLabel(iso: string, bucket: Bucket): string {
  return bucket === 'month' ? new Date(iso).toLocaleDateString('en-GB', { month: 'short' }) : formatDate(iso);
}

/** "Yesterday", "Today" or "Tomorrow"; null for any other day. */
function nearDay(iso: string, now: number): string | null {
  const d = new Date(iso);
  if (sameDay(d, new Date(now))) return 'Today';
  if (sameDay(d, new Date(now + DAY))) return 'Tomorrow';
  return sameDay(d, new Date(now - DAY)) ? 'Yesterday' : null;
}

/** When something happened or is to: "Today, 09:08", "Yesterday, 14:30" or "25 Nov, 14:30". */
export function moment(iso: string): string {
  return `${dayOf(iso)}, ${formatTime(iso)}`;
}

/** When something happened, in a list: "Today, 09:08", then "Yesterday" and "25 Nov". */
export const lately = (iso: string) => (sameDay(new Date(iso), new Date()) ? moment(iso) : dayOf(iso));

/** "Today", "Yesterday" or "25 Nov". */
export const dayOf = (iso: string) => nearDay(iso, Date.now()) ?? formatDate(iso);

/** A job's target in a table cell: "Today, 17:00", "Tomorrow", "28 Nov", or "Due 25 Nov" once it is `late`. */
export function dueLabel(t: Pick<Ticket, 'status' | 'resolved_at' | 'paused_at' | 'resolution_due_at' | 'is_breaching' | 'pending_reason_display'>): { text: string; late: boolean } {
  if (isDone(t)) return { text: t.resolved_at ? `Done ${sameDay(new Date(t.resolved_at), new Date()) ? formatTime(t.resolved_at) : formatDate(t.resolved_at)}` : 'Done', late: false };
  if (t.paused_at) return { text: t.pending_reason_display || 'On hold', late: false };
  if (!t.resolution_due_at || t.status === 'cancelled') return { text: '-', late: false };
  const due = t.resolution_due_at;
  const day = nearDay(due, Date.now());
  if (t.is_breaching) return { text: `Due ${day === 'Today' ? formatTime(due) : formatDate(due)}`, late: true };
  return { text: day === 'Today' ? `Today, ${formatTime(due)}` : day ?? formatDate(due), late: false };
}
