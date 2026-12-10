import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PILL, PILL_SHAPE, priorityTone, type PillTone } from '@/constants/tickets';
import { ESCALATION_LEVEL } from '@/constants/roles';
import type { Priority, Ticket } from '@/types';

type PillProps = { className?: string } & (
  | { tone: PillTone; shape?: keyof typeof PILL_SHAPE; children?: ReactNode; title?: string }
  | { priority: Pick<Priority, 'name'> | null | undefined }
  | { level: Ticket['current_level'] }
  | { colours: string | undefined; shape?: keyof typeof PILL_SHAPE; children: ReactNode }
);

/**
 * A status, priority, escalation level or SLA word in its colours, or any other
 * word in `colours` of the caller's, at the status shape or the smaller tag.
 *
 * A missing priority, and a ticket still at the technician, render nothing.
 */
export function Pill(props: PillProps) {
  if ('priority' in props) {
    if (!props.priority) return null;
    return <Shape tone={priorityTone(props.priority.name)} className={props.className}>{props.priority.name}</Shape>;
  }
  if ('colours' in props) {
    return <Shape shape={props.shape ?? 'status'} colours={props.colours} className={props.className}>{props.children}</Shape>;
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
  return <Shape tone={props.tone} shape={props.shape} title={props.title} className={props.className}>{props.children ?? PILL[props.tone].label}</Shape>;
}

function Shape({ tone, shape, colours, title, className, children }: {
  tone?: PillTone; shape?: keyof typeof PILL_SHAPE; colours?: string; title?: string; className?: string; children: ReactNode;
}) {
  return (
    <span title={title} className={cn('inline-flex items-center gap-1 whitespace-nowrap text-xs',
      PILL_SHAPE[shape ?? PILL[tone!].shape], colours ?? (tone && PILL[tone].colours), className)}>
      {children}
    </span>
  );
}
