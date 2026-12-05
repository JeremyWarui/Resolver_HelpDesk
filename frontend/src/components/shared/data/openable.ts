import type { KeyboardEvent } from 'react';

/** A row that opens on a click or on Enter, and its hover and focus tint; nothing without `open`. */
export function openable(open: (() => void) | undefined) {
  if (!open) return {};
  return {
    tabIndex: 0,
    onClick: open,
    onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter') open(); },
    className: 'cursor-pointer hover:bg-row-group focus-visible:bg-row-group focus-visible:outline-none',
  };
}
