import type { KeyboardEvent } from 'react';

/** Moves along a row of tabs or options with the arrow keys, choosing and focusing the next one. */
export function rovingKeyDown<K extends string>(
  event: KeyboardEvent<HTMLElement>,
  keys: readonly K[],
  current: K,
  select: (key: K) => void,
): void {
  const last = keys.length - 1;
  const at = keys.indexOf(current);
  const next =
    event.key === 'ArrowRight' || event.key === 'ArrowDown' ? (at === last ? 0 : at + 1)
    : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? (at === 0 ? last : at - 1)
    : event.key === 'Home' ? 0
    : event.key === 'End' ? last
    : null;
  if (next === null) return;
  event.preventDefault();
  select(keys[next]);
  (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
}
