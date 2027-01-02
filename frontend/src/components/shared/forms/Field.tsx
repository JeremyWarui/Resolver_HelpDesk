import { useId, type ComponentProps, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

/** A form's fields, two to a line; a `wide` one takes the whole line. */
export const Fields = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-3.5">{children}</div>;

interface Common { label: string; wide?: boolean; /** A line under the field. */ help?: ReactNode }

function Field({ id, label, wide, help, children }: Common & { id: string; children: ReactNode }) {
  return (
    <div className={cn('min-w-0', wide && 'col-span-full')}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {help && <p id={`${id}-help`} className="mt-1.5 text-sm text-text-muted">{help}</p>}
    </div>
  );
}

/** A line of text. */
export function TextField({ label, wide, help, onChange, ...input }: Common & { onChange?: (value: string) => void } & Omit<ComponentProps<'input'>, 'onChange'>) {
  const id = useId();
  return (
    <Field id={id} label={label} wide={wide} help={help}>
      <Input id={id} aria-describedby={help ? `${id}-help` : undefined} onChange={(e) => onChange?.(e.target.value)} {...input} />
    </Field>
  );
}

/** Several lines of text. */
export function TextBox({ label, wide, help, onChange, ...area }: Common & { onChange: (value: string) => void } & Omit<ComponentProps<'textarea'>, 'onChange'>) {
  const id = useId();
  return (
    <Field id={id} label={label} wide={wide} help={help}>
      <Textarea id={id} rows={3} aria-describedby={help ? `${id}-help` : undefined} onChange={(e) => onChange(e.target.value)} {...area} />
    </Field>
  );
}

/** One of a list, by its id. */
export function PickField({ label, wide, help, options, value, onChange, disabled, placeholder = 'Choose' }: Common & {
  options: { id: number | string; name: string }[];
  value: number | string | null;
  onChange: (id: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <Field id={id} label={label} wide={wide} help={help}>
      <Select value={value == null ? '' : String(value)} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} className="w-full"><SelectValue placeholder={placeholder} /></SelectTrigger>
        <SelectContent>{options.map((o) => <SelectItem key={o.id} value={String(o.id)}>{o.name}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
  );
}

/** Choices in boxes, tinted when on: any number of them, or `one`. */
export function ChipField<T extends string | number>({ label, options, chosen, onChange, one }: {
  label: string;
  options: readonly { id: T; name: string }[];
  chosen: readonly T[];
  onChange: (chosen: T[]) => void;
  one?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="col-span-full">
      <legend className="mb-1.25 text-ui font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o.id} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-sm border border-control-border px-3 text-sm has-checked:border-action has-checked:bg-nav-hover has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
            <input type={one ? 'radio' : 'checkbox'} name={name} className="size-4 accent-action outline-none" checked={chosen.includes(o.id)}
              onChange={(e) => onChange(one ? [o.id] : e.target.checked ? [...chosen, o.id] : chosen.filter((x) => x !== o.id))} />
            {o.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Why a form was not sent. */
export const FormError = ({ children }: { children: ReactNode }) => (children ? <p role="alert" className="text-sm font-semibold text-pill-critical">{children}</p> : null);

/** What is wrong with the record being edited. */
export const FormWarning = ({ children }: { children: ReactNode }) => <p role="note" className="rounded-md border border-chip-warn-border bg-chip-warn-bg px-3 py-2.5 text-sm">{children}</p>;
