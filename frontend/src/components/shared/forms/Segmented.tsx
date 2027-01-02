import { cn } from '@/lib/utils';

/** What a card shows, one of a few, side by side in its heading. */
export function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly { key: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-md bg-subtle p-0.75">
      {options.map((o) => (
        <button key={o.key} type="button" aria-pressed={o.key === value} onClick={() => onChange(o.key)}
          className={cn('h-8 rounded-sm px-2.75 text-ui', o.key === value ? 'bg-card font-bold text-action shadow-segment' : 'font-medium text-text-body hover:text-text')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
