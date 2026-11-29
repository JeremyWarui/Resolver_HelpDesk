// A rating in stars: shown, or chosen with a press. Arrow keys only move
// along; Enter or a press chooses.

import { useState } from 'react';
import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import { rovingKeyDown } from '@/utils/roving';

const KEYS = ['1', '2', '3', '4', '5'] as const;

const SIZE = { sm: 'size-3.5', md: 'size-4.5', lg: 'size-5.5' } as const;

export function Stars({ value = 0, onRate, label, size = 'md', disabled = false, className }: {
  value?: number;
  /** Makes the stars a choice, made on press; `value` is the one chosen. */
  onRate?: (stars: number) => void;
  /** What is being rated, for screen readers. */
  label?: string;
  size?: keyof typeof SIZE;
  disabled?: boolean;
  className?: string;
}) {
  const [shown, setShown] = useState(0);
  const lit = shown || value;
  const star = (n: number) => (
    <Star aria-hidden className={cn(SIZE[size], n <= lit ? 'fill-tone-gold text-tone-gold' : 'fill-none text-control-border')} strokeWidth={1.5} />
  );

  if (!onRate) {
    return <span role="img" aria-label={`${value} of 5 stars`} className={cn('inline-flex gap-px', className)}>{KEYS.map((k) => <span key={k}>{star(Number(k))}</span>)}</span>;
  }

  return (
    <span role="radiogroup" aria-label={label ? `Rate ${label}` : 'Rate'} className={cn('inline-flex gap-px', className)}
      onMouseLeave={() => setShown(0)}>
      {KEYS.map((k) => {
        const n = Number(k);
        return (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={(shown || value) === n}
            aria-label={`${n} star${n > 1 ? 's' : ''}`}
            disabled={disabled}
            // With nothing chosen the first star takes focus; after that the chosen one.
            tabIndex={(shown || value || 1) === n ? 0 : -1}
            onClick={() => onRate(n)}
            onMouseEnter={() => setShown(n)}
            onKeyDown={(e) => {
              // From nothing chosen, Right lands on one star and Left on five.
              const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp';
              const at = shown || value;
              rovingKeyDown(e, KEYS, at ? String(at) as typeof KEYS[number] : back ? '1' : '5', (key) => setShown(Number(key)));
            }}
            className="rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {star(n)}
          </button>
        );
      })}
    </span>
  );
}
