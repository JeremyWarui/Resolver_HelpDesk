import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

/** A compact select for a panel's or a page's header: a period, or the campus or trade a report covers. */
export default function HeaderSelect({ label, value, onChange, options }: {
  /** Names the control for a screen reader, since it sits beside a title. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="h-8 w-auto gap-2 rounded-lg border-control-border px-3 text-ui font-semibold shadow-none">
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
