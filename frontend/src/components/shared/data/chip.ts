import { cn } from '@/lib/utils';

/** A chip's look, on or off; `warn` tints one that is off. */
export function chipClass(on: boolean, warn = false): string {
  return cn(
    'inline-flex h-7.5 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-ui font-semibold transition-colors disabled:opacity-50',
    on ? 'border-dark bg-dark text-white'
      : warn ? 'border-chip-warn-border bg-chip-warn-bg text-pill-medium hover:bg-pill-medium-bg'
        : 'border-chip-border bg-page text-text-body hover:bg-subtle',
  );
}
