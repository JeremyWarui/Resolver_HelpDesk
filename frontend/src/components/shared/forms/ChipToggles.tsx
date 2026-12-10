import { chipClass } from '@/components/shared/data/chip';

/** A row of chips, any number on at once: a side form's trades or facility types. */
export function ChipToggles<T extends string | number>({ label, options, chosen, onChange, disabled }: {
  label: string;
  options: { value: T; label: string }[];
  chosen: T[];
  onChange: (chosen: T[]) => void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = chosen.includes(o.value);
        return (
          <button key={o.value} type="button" aria-pressed={on} disabled={disabled} className={chipClass(on)}
            onClick={() => onChange(on ? chosen.filter((v) => v !== o.value) : [...chosen, o.value])}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
