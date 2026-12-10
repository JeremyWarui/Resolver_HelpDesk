import { cn } from '@/lib/utils';

/** The Active switch of a side form, with a line on what turning it off does. */
export function SwitchRow({ value, onChange, help }: { value: boolean; onChange: (on: boolean) => void; help: string }) {
  return (
    <div className="flex items-center gap-3 rounded-[10px] bg-row-group px-3.5 py-3">
      <span className="flex flex-1 flex-col">
        <span className="text-ui font-semibold">Active</span>
        <span className="text-xs leading-tight text-text-muted">{help}</span>
      </span>
      <button type="button" role="switch" aria-checked={value} aria-label="Active" onClick={() => onChange(!value)}
        className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', value ? 'bg-tone-green' : 'bg-chip-border')}>
        <span className={cn('absolute top-0.5 size-4 rounded-full bg-white transition-all', value ? 'right-0.5' : 'left-0.5')} />
      </button>
    </div>
  );
}
