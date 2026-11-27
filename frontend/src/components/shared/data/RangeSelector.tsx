import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Check, ChevronDown } from 'lucide-react';
import { RANGE_KEYS, fiscalPeriods, fyName, periodLabel, samePeriod, type ReportPeriod } from '@/constants/analytics';

interface Props {
  value: ReportPeriod;
  onChange: (period: ReportPeriod) => void;
  /** Also offer financial years and their quarters. */
  fiscal?: boolean;
}

/** Picks the window a report is read over. */
export default function RangeSelector({ value, onChange, fiscal = false }: Props) {
  const item = (period: ReportPeriod, label = periodLabel(period)) => (
    <DropdownMenuItem key={periodLabel(period)} onClick={() => onChange(period)} className="justify-between gap-4">
      {label}
      {samePeriod(period, value) && <Check className="h-3.5 w-3.5" />}
    </DropdownMenuItem>
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-8 gap-1.5 px-3 text-ui font-semibold">
          {periodLabel(value)} <ChevronDown className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[70vh] overflow-y-auto">
        {fiscal && <DropdownMenuLabel className="text-xs text-muted-foreground">Rolling</DropdownMenuLabel>}
        {RANGE_KEYS.map((key) => item({ kind: 'range', key }))}
        {fiscal && fiscalPeriods().map((year) => {
          const [whole, ...quarters] = year;
          const fy = whole.kind === 'fiscal' ? whole.fy : 0;
          return [
            <DropdownMenuSeparator key={`sep-${fy}`} />,
            <DropdownMenuLabel key={`label-${fy}`} className="text-xs text-muted-foreground">
              Financial year {fyName(fy)}
            </DropdownMenuLabel>,
            item(whole, 'Whole year'),
            ...quarters.map((q) => item(q, q.kind === 'fiscal' ? `Quarter ${q.quarter}` : periodLabel(q))),
          ];
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
