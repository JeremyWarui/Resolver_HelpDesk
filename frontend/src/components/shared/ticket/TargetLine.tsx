// The one line on a job's resolution target: how long it took against it, how
// long is left, or that the clock is paused and what for.

import { useEffect, useState } from 'react';
import { Check, Clock, Pause } from 'lucide-react';
import { cn } from '@/lib/utils';
import { dueWhen, duration } from '@/utils/date';
import { isDone } from '@/constants/tickets';
import type { Ticket } from '@/types';

export function TargetLine({ ticket }: { ticket: Ticket }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const target = ticket.priority?.resolution_minutes;
  const started = new Date(ticket.clock_started_at).getTime();

  let tone: 'green' | 'amber' | 'red' | 'plain' = 'plain';
  let Icon = Clock;
  let lead: string;
  let rest = '';

  if (ticket.resolved_at && isDone(ticket)) {
    // Settled work is judged by the server's verdict, never against the clock now.
    const missed = ticket.sla_outcome === 'missed';
    tone = missed ? 'red' : ticket.sla_outcome === 'met' ? 'green' : 'plain';
    Icon = Check;
    lead = `Done in ${duration((new Date(ticket.resolved_at).getTime() - started) / 1000)}`;
    const verdict = missed ? ', missed' : ticket.sla_outcome === 'met' ? ', on time' : '';
    if (target) rest = `, target ${duration(target * 60)}${verdict}`;
  } else if (ticket.paused_at) {
    Icon = Pause;
    lead = 'Clock paused';
    rest = ticket.pending_reason_display ? ` · ${ticket.pending_reason_display}` : ' while on hold';
  } else if (ticket.resolution_due_at) {
    // Late is the server's word: a browser clock that runs fast or slow only shifts the minutes shown.
    const due = new Date(ticket.resolution_due_at).getTime();
    if (ticket.is_breaching) {
      tone = 'red';
      lead = `Overdue by ${duration(Math.max(60, (now - due) / 1000))}`;
      rest = due <= now ? ` · was due ${dueWhen(ticket.resolution_due_at, now)}` : '';
    } else {
      const when = dueWhen(ticket.resolution_due_at, now);
      tone = when.startsWith('today') ? 'amber' : 'plain';
      lead = `Due ${when}`;
      rest = due > now ? ` · ${duration((due - now) / 1000)} left` : '';
    }
  } else {
    return null;
  }

  return (
    <p className={cn('inline-flex items-center gap-1.5 text-detail', {
      green: 'text-green-ink [&_svg]:text-tone-green',
      amber: 'text-amber-ink [&_svg]:text-tone-amber',
      red: 'text-pill-overdue [&_svg]:text-tone-red',
      plain: 'text-text-label [&_svg]:text-text-muted',
    }[tone])}>
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span><b className="font-bold">{lead}</b>{rest}</span>
    </p>
  );
}
