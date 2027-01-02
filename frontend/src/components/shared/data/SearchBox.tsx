import { Search } from 'lucide-react';

/** A list's search field, beside its filters. On a phone it takes the row. */
export function SearchBox({ id, label, placeholder, value, onChange }: {
  id?: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="relative block w-60 max-sm:w-full">
      <Search className="pointer-events-none absolute top-3 left-3 size-4 text-text-muted" aria-hidden />
      <input id={id} type="search" aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full rounded-md border border-control-border bg-card pr-3 pl-8.5 text-sm outline-none placeholder:text-text-muted focus:border-ring focus:ring-3 focus:ring-ring/50" />
    </label>
  );
}
