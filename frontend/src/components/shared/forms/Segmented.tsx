import { cn } from '@/lib/utils';

/** One choice of a few, side by side, as a radio group: the job panel's next step, a problem's default priority. */
export function Segmented<T extends string | number>({ label, options, value, onChange, className }: {
  label: string;
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('flex gap-0.5 rounded-lg bg-subtle p-0.75', className)}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}
          className={cn('flex-1 rounded-md py-1.5 text-ui font-semibold', o.value === value ? 'bg-card text-text shadow-segment' : 'text-text-muted hover:text-text')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
