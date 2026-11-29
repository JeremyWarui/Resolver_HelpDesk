import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';

/** A list's search field, beside its chips. */
export function SearchBox({ label, placeholder, value, onChange, className }: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <label className={cn('relative w-65', className)}>
      <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.75 text-text-muted" aria-hidden />
      <input type="search" aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)}
        className="h-9 w-full rounded-lg border border-control-border bg-card pr-3 pl-8 text-ui outline-none placeholder:text-text-muted focus:border-ring focus:ring-3 focus:ring-ring/50" />
    </label>
  );
}
