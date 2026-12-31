import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Controls, and layers opened over the page, that a click may land on without closing the panel. */
const ACTS = 'a,button,input,select,textarea,label,[tabindex],[role="row"],[role="button"],[role="option"],[role="menuitem"],[role="tab"],[role="dialog"],[role="alertdialog"],[data-radix-popper-content-wrapper],[data-sonner-toaster]';

/** A list, menu or dialog open over the page. */
const OVER = '[role="listbox"],[role="menu"],[data-radix-popper-content-wrapper],[role="alertdialog"],[role="dialog"][data-state="open"]';

/** Whether a click landed on something that acts: a control, or anything that shows the pointing hand. */
const acts = (target: Element) => !!target.closest(ACTS) || getComputedStyle(target).cursor === 'pointer';

/** How wide the panel is: a job with its tabs, or a setup form. */
const WIDTH = { job: 'sm:w-122', form: 'sm:w-105' } as const;

/** The panel that slides over the right of a page, or fills a phone's screen. Escape closes it. */
export function SidePanel({ labelledBy, width, onClose, closeOnOutsideClick = false, children }: {
  /** The id of the panel's title. */
  labelledBy: string;
  width: keyof typeof WIDTH;
  onClose: () => void;
  /** Clicking the page's empty space closes it too. Clicking a row, button or link does not. */
  closeOnOutsideClick?: boolean;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A dialog over the panel that Escape just closed has already taken the key.
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const over = (document.activeElement as HTMLElement | null)?.closest('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]');
      if (!over || over === panel.current) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!closeOnOutsideClick) return;
    // Judge a click by where the press began. Closing a menu or list over the page must not close the panel too.
    let fromOutside = false;
    const onPress = (e: PointerEvent) => {
      const target = e.target as Element | null;
      fromOutside = !!target && !panel.current?.contains(target) && !acts(target) && !document.querySelector(OVER);
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      const close = fromOutside && !!target?.isConnected && !panel.current?.contains(target) && !acts(target) && !window.getSelection()?.toString();
      fromOutside = false;
      if (close) onClose();
    };
    document.addEventListener('pointerdown', onPress, true);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('pointerdown', onPress, true);
      document.removeEventListener('click', onClick);
    };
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
