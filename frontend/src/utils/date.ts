import type { Bucket, Ticket } from '@/types';
import { isDone } from '@/constants/tickets';

const MINUTE = 60_000;
const DAY = 86_400_000;

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** "14:30": a time of day, 24-hour. */
function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** "25 Nov", or "25 Nov 2025" when it is not this year or `withYear` asks for it: every date the app shows. */
export function formatDate(iso: string, withYear = false): string {
  const d = new Date(iso);
  const thisYear = !withYear && d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(thisYear ? {} : { year: 'numeric' }) });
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

/** "11:25" today, otherwise its date; with `withTime`, "24 Nov, 11:25". */
export function clockTime(iso: string, withTime = false): string {
  if (sameDay(new Date(iso), new Date())) return formatTime(iso);
  return withTime ? formatDateTime(iso) : formatDate(iso);
}

/** A length of time: "40m", "2h 15m" or "3d 4h". Matches `duration` in `analytics/report_format.py`. */
export function duration(seconds: number | null | undefined): string {
  if (seconds == null) return '—';
  const minutes = Math.max(0, Math.round(seconds / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  if (h < 24) return m ? `${h}h ${m}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
}

/** How long ago, as the app says every one: "just now", "5m ago", "2h ago", "3d ago", then the date from a week. */
export function ago(iso: string, now: number = Date.now()): string {
  const mins = Math.floor((now - new Date(iso).getTime()) / MINUTE);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h ago`;
  if (mins < 7 * 1440) return `${Math.floor(mins / 1440)}d ago`;
  return formatDate(iso);
}

/** A chart's label for one bar: "Week 2" for the second week, "Nov" for a month, "19 Nov" for a day. */
export function bucketLabel(iso: string, bucket: Bucket, index: number): string {
  if (bucket === 'week') return `Week ${index + 1}`;
  return bucket === 'month' ? new Date(iso).toLocaleDateString('en-GB', { month: 'short' }) : formatDate(iso);
}

/** "Today" or "Tomorrow"; null for any other day. */
function nearDay(iso: string, now: number): string | null {
  const d = new Date(iso);
  if (sameDay(d, new Date(now))) return 'Today';
  if (sameDay(d, new Date(now + DAY))) return 'Tomorrow';
  return null;
}

/** A deadline in a sentence: "today, 17:00", "tomorrow, 09:00" or "28 Nov, 17:00". */
export function dueWhen(iso: string, now: number = Date.now()): string {
  return `${nearDay(iso, now)?.toLowerCase() ?? formatDate(iso)}, ${formatTime(iso)}`;
}

/** A job's target in a table cell: "Done 10:20", "Today 17:00", "28 Nov", or "Overdue 2d", which is `late`. */
export function dueLabel(t: Pick<Ticket, 'status' | 'resolved_at' | 'paused_at' | 'resolution_due_at' | 'is_breaching'>): { text: string; late: boolean } {
  if (isDone(t)) return { text: t.resolved_at ? `Done ${clockTime(t.resolved_at)}` : 'Done', late: false };
  if (t.paused_at) return { text: 'On hold', late: false };
  if (!t.resolution_due_at) return { text: '—', late: false };

  const due = t.resolution_due_at;
  const now = Date.now();
  if (t.is_breaching) {
    // At least a minute, in case this computer's clock is behind the server's.
    const seconds = Math.max(60, (now - new Date(due).getTime()) / 1000);
    return { text: `Overdue ${duration(seconds).split(' ')[0]}`, late: true };
  }
  const day = nearDay(due, now);
  return { text: day ? `${day} ${formatTime(due)}` : formatDate(due), late: false };
}

/** A day's heading in a list by day: "Today", "Yesterday", or "Mon 24 Nov". */
export function dayHeading(iso: string): string {
  const now = Date.now();
  const d = new Date(iso);
  if (sameDay(d, new Date(now))) return 'Today';
  if (sameDay(d, new Date(now - DAY))) return 'Yesterday';
  return `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${formatDate(iso)}`;
}
