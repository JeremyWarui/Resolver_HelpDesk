import type { KeyboardEvent } from 'react';

/** A row that opens on a click or on Enter pressed on the row itself, and its hover tint and focus ring; nothing without `open`. */
export function openable(open: (() => void) | undefined) {
  if (!open) return {};
  return {
    tabIndex: 0,
    onClick: open,
    onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' && e.target === e.currentTarget) open(); },
    className: 'cursor-pointer hover:bg-row-group outline-ring -outline-offset-2 focus-visible:outline-2',
  };
}
