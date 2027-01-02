// A rating in stars: shown, or chosen with a press. Arrow keys only move
// along; Enter or a press chooses.

import { useState } from 'react';
import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import { rovingKeyDown } from '@/utils/roving';
import { plural } from '@/utils/format';

const KEYS = ['1', '2', '3', '4', '5'] as const;

export function Stars({ value = 0, onRate, label, disabled = false }: {
  value?: number;
  /** Makes the stars a choice, made on press; `value` is the one chosen. */
  onRate?: (stars: number) => void;
  /** What is being rated, for screen readers. */
  label?: string;
  disabled?: boolean;
}) {
  const [shown, setShown] = useState(0);
  const lit = shown || value;
  const star = (n: number) => (
    <Star aria-hidden className={cn(onRate ? 'size-5.25 sm:in-[table]:size-4.5' : 'size-4.25', n <= lit ? 'fill-tone-gold text-tone-gold' : 'fill-none text-control-border')} strokeWidth={1.5} />
  );

  if (!onRate) {
    return <span role="img" aria-label={`${value} of 5 stars`} className="inline-flex gap-px">{KEYS.map((k) => <span key={k}>{star(Number(k))}</span>)}</span>;
  }

  return (
    <span role="radiogroup" aria-label={label ? `Rate ${label}` : 'Rate'} className="inline-flex gap-px"
      onMouseLeave={() => setShown(0)}>
      {KEYS.map((k) => {
        const n = Number(k);
        return (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={(shown || value) === n}
            aria-label={plural(n, 'star')}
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
            className="inline-flex h-10 w-8 items-center justify-center rounded-sm sm:in-[table]:h-8.5 sm:in-[table]:w-5.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {star(n)}
          </button>
        );
      })}
    </span>
  );
}
