import { Input } from '@/components/ui/input';
import { FIELD } from '@/components/shared/forms/field';
import { cn } from '@/lib/utils';

/** The one number the section rings about a request, its label kept in the field once it is filled. */
export function ContactField({ value, onChange, className }: { value: string; onChange: (contact: string) => void; className?: string }) {
  return (
    <label className={cn('relative sm:w-55', className)}>
      <span className="pointer-events-none absolute top-2.25 left-2.75 text-xs font-semibold text-text-muted">Contact</span>
      <Input aria-label="Contact number" placeholder="Optional" value={value} onChange={(e) => onChange(e.target.value)} className={cn(FIELD, 'pl-17.5')} />
    </label>
  );
}
