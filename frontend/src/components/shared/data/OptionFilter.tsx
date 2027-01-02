import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

/** What a dropdown above a table sets, written before it. */
export function Named({ name, children }: { name: string; children: ReactNode }) {
  return <span className="inline-flex items-center gap-1.75 text-ui whitespace-nowrap text-text-muted max-sm:flex-[1_1_40%]"><span aria-hidden>{name}</span>{children}</span>;
}

/** A dropdown's button, with its name before it. */
export const MENU = 'h-10 min-w-25 max-w-45 justify-between rounded-md px-2.75 text-sm font-normal max-sm:max-w-none max-sm:flex-1';

/** One filter dropdown: everything, or one of `options`. */
export function OptionFilter({ noun, options, value, onChange }: {
  noun: string;
  options: { id: number | string; name: string }[];
  value: string | undefined;
  onChange: (id: string | undefined) => void;
}) {
  const current = options.find((o) => String(o.id) === value)?.name;
  return (
    <Named name={noun}><DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className={cn(MENU, !current && 'text-text-muted')} aria-label={`${noun}: ${current ?? 'all'}`}>
          <span className="truncate">{current ?? 'All'}</span>
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-96 overflow-y-auto">
        <DropdownMenuRadioGroup value={value ?? 'all'} onValueChange={(v) => onChange(v === 'all' ? undefined : v)}>
          <DropdownMenuRadioItem value="all">All</DropdownMenuRadioItem>
          {options.map((o) => <DropdownMenuRadioItem key={o.id} value={String(o.id)}>{o.name}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu></Named>
  );
}
