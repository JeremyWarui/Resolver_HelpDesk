// The dropdowns above a ticket table: what narrows it, its grouping and its columns.

import { ChevronDown, Columns3 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { MENU, Named, OptionFilter } from '@/components/shared/data/OptionFilter';
import { cn } from '@/lib/utils';
import { useCampuses, useFacilities } from '@/hooks/useOrganizations';
import { useTechnicians } from '@/hooks/useTechnicians';
import { useTicketFilterOptions } from '@/hooks/tickets/useTickets';
import { COLUMNS, GROUPS, type ColumnId, type FilterId, type GroupBy } from '@/constants/ticketColumns';

/** The id each filter is set to. */
export type Filters = Partial<Record<FilterId, string>>;

interface FilterProps {
  filters: Filters;
  onChange: (id: FilterId, value: string | undefined) => void;
}

function CampusFilter({ filters, onChange }: FilterProps) {
  const { campuses } = useCampuses();
  return <OptionFilter noun="Campus" options={campuses} value={filters.campus} onChange={(v) => onChange('campus', v)} />;
}

/** The buildings the viewer's tickets can be in, or those at the campus chosen. Above one campus a building's own follows its name. */
function BuildingFilter({ filters, onChange }: FilterProps) {
  const { facilities } = useFacilities(Number(filters.campus) || undefined);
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
        <Button variant="outline" size="icon" className="max-sm:hidden" aria-label="Columns"><Columns3 /></Button>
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
