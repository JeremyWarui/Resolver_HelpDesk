import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** What someone wrote on a job, boxed: a description, a comment, a note with a move; green when it says how the job was done. */
export function Note({ children, done }: { children: ReactNode; done?: boolean }) {
  return (
    <p className={cn('rounded-lg border px-3 py-2.25 text-ui leading-[1.45] whitespace-pre-wrap',
      done ? 'border-note-done-border bg-note-done-bg' : 'border-divider bg-row-group')}>{children}</p>
  );
}
