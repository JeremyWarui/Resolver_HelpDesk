import type { Bucket, Ticket } from '@/types';

/** "15 Jan 2025, 14:30": the 24-hour form every date and time is shown in. */
export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-KE', {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

/** How long since a moment, as a table's Age column shows it: "12m", "2h", "3d", then the date. */
export function age(dateString: string): string {
  const date = new Date(dateString);
  const mins = Math.floor((Date.now() - date.getTime()) / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  // The year only when it is not this one: "26 Nov", "26 Nov 2025".
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** A duration as "2h 15m". Analytics reports every duration in seconds. */
export function formatSeconds(s: number | null): string {
  if (s == null) return '—';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** How far past target, as Service quality says it: whole days, or hours under a day. Mirrors `past_target` in `analytics/export.py`. */
export function pastTarget(seconds: number): string {
  const hours = Math.max(1, Math.round(seconds / 3600));
  const [n, unit] = hours < 24 ? [hours, 'hour'] : [Math.round(seconds / 86_400), 'day'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

/** A target as SLA Rules and the catalogue say it: "30 min", "8 h", "1 h 30 min", then "1 day" and "2 days 4 h". */
export function formatMinutes(m: number): string {
  if (m < 60) return `${m} min`;
  if (m < 1440) {
    const h = Math.floor(m / 60);
    return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  }
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return `${d} day${d === 1 ? '' : 's'}${h ? ` ${h} h` : ''}`;
}

/** A chart's label for one bar: "Week 2" for the second week, "Nov" for a month, "Nov 19" for a day. */
export function bucketLabel(iso: string, bucket: Bucket, index: number): string {
  if (bucket === 'week') return `Week ${index + 1}`;
  return new Date(iso).toLocaleDateString('en-US', bucket === 'month' ? { month: 'short' } : { month: 'short', day: 'numeric' });
}

/** A length of time as the job panel says it: "40m", "2h 40m", "24h", then "3d 4h" from two days. */
export function span(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (h < 48) return m ? `${h}h ${m}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const hhmm = (d: Date) => d.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit', hour12: false });
const dayMonthOf = (d: Date) => d.toLocaleDateString('en-KE', { day: 'numeric', month: 'short' });

/** "25 Nov": a day in running text. */
export const dayMonth = (iso: string) => dayMonthOf(new Date(iso));

/** When something happened: "11:25" today, "24 Nov" before, or "24 Nov, 11:25" with `withTime`. */
export function clockTime(iso: string, withTime = false, now: number = Date.now()): string {
  const d = new Date(iso);
  if (sameDay(d, new Date(now))) return hhmm(d);
  return withTime ? `${dayMonthOf(d)}, ${hhmm(d)}` : dayMonthOf(d);
}

/** A deadline: "today, 17:00", "tomorrow, 09:00" or "28 Nov, 17:00". */
export function dueWhen(iso: string, now: number = Date.now()): string {
  const d = new Date(iso);
  const tomorrow = new Date(now + 86_400_000);
  const day = sameDay(d, new Date(now)) ? 'today' : sameDay(d, tomorrow) ? 'tomorrow' : dayMonthOf(d);
  return `${day}, ${hhmm(d)}`;
}

/**
 * A job's target as one table cell says it: "Done 10:20", "Today 17:00",
 * "Tomorrow 09:00", "28 Nov", or "Overdue 10d", which is `late`.
 */
export function dueLabel(t: Pick<Ticket, 'status' | 'resolved_at' | 'paused_at' | 'resolution_due_at' | 'is_breaching'>, now: number = Date.now()): { text: string; late: boolean } {
  const settled = t.status === 'resolved' || t.status === 'closed';
  if (settled) {
    if (!t.resolved_at) return { text: 'Done', late: false };
    const d = new Date(t.resolved_at);
    return { text: `Done ${sameDay(d, new Date(now)) ? hhmm(d) : dayMonthOf(d)}`, late: false };
  }
  if (t.paused_at) return { text: 'On hold', late: false };
  if (!t.resolution_due_at) return { text: '—', late: false };
  const due = new Date(t.resolution_due_at);
  if (t.is_breaching) {
    const mins = Math.max(1, Math.floor((now - due.getTime()) / 60_000));
    const by = mins < 60 ? `${mins}m` : mins < 1440 ? `${Math.floor(mins / 60)}h` : `${Math.floor(mins / 1440)}d`;
    return { text: `Overdue ${by}`, late: true };
  }
  const when = dueWhen(t.resolution_due_at, now);
  return { text: when.startsWith('today') ? `Today ${hhmm(due)}` : when.startsWith('tomorrow') ? `Tomorrow ${hhmm(due)}` : dayMonthOf(due), late: false };
}

/** When something was said, as a message lists it: "5 min", "2 h", "Yesterday", then "25 Nov". */
export function said(iso: string, now: number = Date.now()): string {
  const d = new Date(iso);
  const mins = Math.max(0, Math.floor((now - d.getTime()) / 60_000));
  if (sameDay(d, new Date(now))) return mins < 1 ? 'Now' : mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h`;
  return sameDay(d, new Date(now - 86_400_000)) ? 'Yesterday' : dayMonthOf(d);
}

/** A day's heading in a list by day: "Today", "Yesterday", or "Mon 24 Nov". */
export function dayHeading(iso: string, now: number = Date.now()): string {
  const d = new Date(iso);
  if (sameDay(d, new Date(now))) return 'Today';
  if (sameDay(d, new Date(now - 86_400_000))) return 'Yesterday';
  return d.toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** How long ago, as an inbox's When column says it: "10 min", "2 h", then "3 d". */
export function shortAgo(iso: string, now: number = Date.now()): string {
  const mins = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (mins < 60) return `${mins} min`;
  return mins < 1440 ? `${Math.floor(mins / 60)} h` : `${Math.floor(mins / 1440)} d`;
}

/** "25 Nov, 21:40": a moment with its day, however long ago. */
export function shortDateTime(iso: string): string {
  const d = new Date(iso);
  return `${dayMonthOf(d)}, ${hhmm(d)}`;
}
