// The dropdowns above a ticket table: campus, trade, grouping and columns.

import type { ReactNode } from 'react';
import { ChevronDown, Filter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { useTradeCodes } from '@/hooks/useCatalogue';
import { useCampuses } from '@/hooks/useOrganizations';
import { useTicketFilterOptions } from '@/hooks/tickets/useTickets';
import { COLUMNS, type ColumnId } from '@/constants/ticketColumns';

interface FilterProps {
  /** The id chosen, or null for all. */
  value: number | null;
  onChange: (id: number | null) => void;
}

/** Narrows the table to one trade, from the trades the viewer's tickets are in. */
export function TradeFilter({ value, onChange }: FilterProps) {
  const { trades } = useTicketFilterOptions();
  const codeOf = useTradeCodes();
  return <OptionFilter noun="Trade" all="All trades" options={trades} value={value} onChange={onChange}
    show={(t) => <TradeBadge code={codeOf(t.name)} name={t.name} />} />;
}

/** Narrows the table to one campus. */
export function CampusFilter({ value, onChange }: FilterProps) {
  const { campuses } = useCampuses();
  return <OptionFilter noun="Campus" all="All campuses" options={campuses} value={value} onChange={onChange} show={(c) => c.name} />;
}

/** One filter dropdown: everything, or one of `options`. */
function OptionFilter<T extends { id: number; name: string }>({ noun, all, options, value, onChange, show }: FilterProps & {
  noun: string;
  all: string;
  options: T[];
  show: (option: T) => ReactNode;
}) {
  const current = options.find((o) => o.id === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-8" aria-label={`${noun}: ${current?.name ?? all.toLowerCase()}`}>
          {current ? show(current) : all}
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={String(value ?? 'all')} onValueChange={(v) => onChange(v === 'all' ? null : Number(v))}>
          <DropdownMenuRadioItem value="all">{all}</DropdownMenuRadioItem>
          {options.map((o) => <DropdownMenuRadioItem key={o.id} value={String(o.id)}>{show(o)}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Groups the rows by job card, or not at all. */
export function GroupMenu({ grouped, onChange }: { grouped: boolean; onChange: (grouped: boolean) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-8">Group: {grouped ? 'Job card' : 'None'} <ChevronDown /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={grouped ? 'card' : 'none'} onValueChange={(v) => onChange(v === 'card')}>
          <DropdownMenuRadioItem value="card">Job card</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="none">None</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Shows and hides columns. The job itself always shows. */
export function ColumnsMenu({ columns, hidden, onToggle }: {
  columns: ColumnId[];
  hidden: ReadonlySet<ColumnId>;
  onToggle: (id: ColumnId) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" className="size-8" aria-label="Columns"><Filter /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {columns.filter((id) => id !== 'job' && typeof COLUMNS[id].header === 'string').map((id) => (
          <DropdownMenuCheckboxItem key={id} checked={!hidden.has(id)} onCheckedChange={() => onToggle(id)}>
            {COLUMNS[id].header as string}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
