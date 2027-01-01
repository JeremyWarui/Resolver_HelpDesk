// The dropdowns above a ticket table: what narrows it, its grouping and its columns.

import type { ReactNode } from 'react';
import { ChevronDown, Columns3 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { useCampuses, useFacilities } from '@/hooks/useOrganizations';
import { useTechnicians } from '@/hooks/useTechnicians';
import { useTicketFilterOptions } from '@/hooks/tickets/useTickets';
import { COLUMNS, GROUPS, type ColumnId, type FilterId, type GroupBy } from '@/constants/ticketColumns';

/** The id each filter is set to. */
export type Filters = Partial<Record<FilterId, number>>;

interface FilterProps {
  filters: Filters;
  onChange: (id: FilterId, value: number | undefined) => void;
}

function CampusFilter({ filters, onChange }: FilterProps) {
  const { campuses } = useCampuses();
  return <OptionFilter noun="Campus" options={campuses} value={filters.campus} onChange={(v) => onChange('campus', v)} />;
}

/** The buildings the viewer's tickets can be in, or those at the campus chosen. Above one campus a building's own follows its name. */
function BuildingFilter({ filters, onChange }: FilterProps) {
  const { facilities } = useFacilities(filters.campus);
  const campuses = new Set(facilities.map((f) => f.campus)).size;
  const options = facilities.map((f) => ({ id: f.id, name: campuses > 1 ? `${f.name}, ${f.campus_name}` : f.name }));
  return <OptionFilter noun="Building" options={options} value={filters.building} onChange={(v) => onChange('building', v)} />;
}

function TradeFilter({ filters, onChange }: FilterProps) {
  const { trades } = useTicketFilterOptions();
  return <OptionFilter noun="Section" options={trades} value={filters.trade} onChange={(v) => onChange('trade', v)} />;
}

function TechnicianFilter({ filters, onChange }: FilterProps) {
  const { technicians } = useTechnicians();
  return <OptionFilter noun="Assigned to" options={technicians.map((t) => ({ id: t.id, name: t.full_name }))}
    value={filters.technician} onChange={(v) => onChange('technician', v)} />;
}

const FILTER = { campus: CampusFilter, building: BuildingFilter, trade: TradeFilter, technician: TechnicianFilter } as const;

/** A view's filters, in a row. */
export function TableFilters({ ids, ...props }: FilterProps & { ids: FilterId[] }) {
  return ids.map((id) => {
    const Filter = FILTER[id];
    return <Filter key={id} {...props} />;
  });
}

/** A dropdown's button, with its name before it. */
const MENU = 'h-10 min-w-20 max-w-45 justify-between rounded-md px-2.75 text-sm font-normal';

/** What a dropdown above the table sets, written before it. */
function Named({ name, children }: { name: string; children: ReactNode }) {
  return <span className="inline-flex items-center gap-1.75 text-ui whitespace-nowrap text-text-muted"><span aria-hidden>{name}</span>{children}</span>;
}

/** One filter dropdown: everything, or one of `options`. */
function OptionFilter({ noun, options, value, onChange }: {
  noun: string;
  options: { id: number; name: string }[];
  value: number | undefined;
  onChange: (id: number | undefined) => void;
}) {
  const current = options.find((o) => o.id === value)?.name;
  return (
    <Named name={noun}><DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className={cn(MENU, !current && 'text-text-muted')} aria-label={`${noun}: ${current ?? 'all'}`}>
          <span className="truncate">{current ?? 'All'}</span>
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-96 overflow-y-auto">
        <DropdownMenuRadioGroup value={String(value ?? 'all')} onValueChange={(v) => onChange(v === 'all' ? undefined : Number(v))}>
          <DropdownMenuRadioItem value="all">All</DropdownMenuRadioItem>
          {options.map((o) => <DropdownMenuRadioItem key={o.id} value={String(o.id)}>{o.name}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu></Named>
  );
}

/** What the rows are gathered under. */
export function GroupMenu({ value, onChange }: { value: GroupBy; onChange: (by: GroupBy) => void }) {
  return (
    <Named name="Group by"><DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className={cn(MENU, value === 'none' && 'text-text-muted')} aria-label={`Group by: ${GROUPS[value].label}`}>{GROUPS[value].label}<ChevronDown /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as GroupBy)}>
          {Object.entries(GROUPS).map(([by, { label }]) => <DropdownMenuRadioItem key={by} value={by}>{label}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu></Named>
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
        <Button variant="outline" size="icon" className="size-10 rounded-md" aria-label="Columns"><Columns3 /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {columns.filter((id) => id !== 'job').map((id) => (
          <DropdownMenuCheckboxItem key={id} checked={!hidden.has(id)} onCheckedChange={() => onToggle(id)}>
            {COLUMNS[id].header}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
