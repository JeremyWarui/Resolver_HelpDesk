import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** How wide the panel is: a job with its tabs, or a setup form. */
const WIDTH = { job: 'sm:w-122', form: 'sm:w-105' } as const;

/**
 * The panel that slides over the right of a page, beside the list it was
 * opened from, and the whole screen on a phone. Escape closes it, unless a
 * dialog, menu or list opened over it has the focus.
 */
export function SidePanel({ labelledBy, width, onClose, children }: {
  /** The id of the panel's title. */
  labelledBy: string;
  width: keyof typeof WIDTH;
  onClose: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const over = (document.activeElement as HTMLElement | null)?.closest('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]');
      if (!over || over === panel.current) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <section
      ref={panel}
      role="dialog"
      aria-modal="false"
      aria-labelledby={labelledBy}
      className={cn('fixed inset-0 z-40 flex flex-col overflow-hidden bg-card shadow-panel sm:inset-auto sm:top-2 sm:right-2 sm:bottom-2 sm:rounded-panel', WIDTH[width])}
    >
      {children}
    </section>
  );
}
