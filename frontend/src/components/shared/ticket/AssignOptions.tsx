// The choices in every dropdown that assigns a ticket or sets its priority.

import { SelectItem } from '@/components/ui/select';
import type { Priority, Technician } from '@/types';

/** Technicians, each with how many live jobs they hold. */
export function TechnicianOptions({ technicians }: { technicians: Technician[] }) {
  return technicians.map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.full_name} · {t.active} active</SelectItem>);
}

/** The priorities, the most urgent first. */
export function PriorityOptions({ priorities }: { priorities: Priority[] }) {
  return [...priorities].sort((a, b) => b.rank - a.rank).map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>);
}
