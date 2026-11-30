import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PILL, PILL_SHAPE, priorityTone, type PillTone } from '@/constants/tickets';
import { ESCALATION_LEVEL } from '@/constants/roles';
import type { Priority, Ticket } from '@/types';

type PillProps = { className?: string } & (
  | { tone: PillTone; children?: ReactNode; title?: string }
  | { priority: Pick<Priority, 'name'> | null | undefined }
  | { level: Ticket['current_level'] }
);

/**
 * A status, priority, escalation level or SLA word in its colours.
 *
 * A missing priority, and a ticket still at the technician, render nothing.
 */
export function Pill(props: PillProps) {
  if ('priority' in props) {
    if (!props.priority) return null;
    return <Shape tone={priorityTone(props.priority.name)} className={props.className}>{props.priority.name}</Shape>;
  }
  if ('level' in props) {
    if (!props.level || props.level === 'technician') return null;
    const words = ESCALATION_LEVEL[props.level];
    return (
      <Shape tone="overdue" title={`Escalated to ${words?.full ?? props.level}`} className={props.className}>
        <ArrowUpRight className="size-3 shrink-0" aria-hidden />
        {words?.short ?? props.level}
      </Shape>
    );
  }
  return <Shape tone={props.tone} title={props.title} className={props.className}>{props.children ?? PILL[props.tone].label}</Shape>;
}

function Shape({ tone, title, className, children }: { tone: PillTone; title?: string; className?: string; children: ReactNode }) {
  return (
    <span title={title} className={cn('inline-flex items-center gap-1 whitespace-nowrap text-xs', PILL_SHAPE[PILL[tone].shape], PILL[tone].colours, className)}>
      {children}
    </span>
  );
}
