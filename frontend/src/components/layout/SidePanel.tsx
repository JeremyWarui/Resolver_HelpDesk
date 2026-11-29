import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Controls, and layers opened over the page, that a click may land on without closing the panel. */
const ACTS = 'a,button,input,select,textarea,label,[tabindex],[role="row"],[role="button"],[role="option"],[role="menuitem"],[role="tab"],[role="dialog"],[role="alertdialog"],[data-radix-popper-content-wrapper],[data-sonner-toaster]';

/** Whether a click landed on something that acts: a control, or anything that shows the pointing hand. */
const acts = (target: Element) => !!target.closest(ACTS) || getComputedStyle(target).cursor === 'pointer';

/** How wide the panel is: a job with its tabs, or a setup form. */
const WIDTH = { job: 'sm:w-122', form: 'sm:w-105' } as const;

/**
 * The panel that slides over the right of a page, beside the list it was
 * opened from, and the whole screen on a phone. Escape closes it, unless a
 * dialog, menu or list opened over it has the focus.
 */
export function SidePanel({ labelledBy, width, onClose, closeOnOutsideClick = false, children }: {
  /** The id of the panel's title. */
  labelledBy: string;
  width: keyof typeof WIDTH;
  onClose: () => void;
  /**
   * A click on the page's empty space closes it too. A click on anything that
   * acts (another row, a button, a link) does its own thing and leaves it open.
   */
  closeOnOutsideClick?: boolean;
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

  useEffect(() => {
    if (!closeOnOutsideClick) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target?.isConnected || panel.current?.contains(target)) return;
      if (acts(target) || window.getSelection()?.toString()) return;
      onClose();
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [closeOnOutsideClick, onClose]);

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
