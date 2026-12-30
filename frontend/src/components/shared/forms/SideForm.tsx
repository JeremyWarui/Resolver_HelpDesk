import { useId, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { SidePanel } from '@/components/layout/SidePanel';

/**
 * A form in the side panel, with Cancel and Save at the foot. Without `submitLabel` it is read only and offers Close.
 * `lead` sits before the title, `aside` at the foot's left, and `cancel` replaces the Cancel button.
 */
export function SideForm({ title, subtitle, lead, saving, submitLabel, aside, cancel, onSubmit, onClose, children }: {
  title: string;
  subtitle?: string;
  lead?: ReactNode;
  saving: boolean;
  submitLabel?: string;
  aside?: ReactNode;
  cancel?: { label: string; onClick: () => void };
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const submit = (e: FormEvent) => { e.preventDefault(); onSubmit(); };
  return (
    <SidePanel labelledBy={titleId} width="form" onClose={onClose}>
      <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-3 border-b border-divider px-4.5 py-4">
          {lead}
          <div className="flex min-w-0 flex-1 flex-col">
            <h2 id={titleId} className="truncate text-lg leading-natural font-extrabold tracking-[-0.02em]">{title}</h2>
            {subtitle && <span className="text-detail text-text-muted">{subtitle}</span>}
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label="Close" onClick={onClose}><X /></Button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4.5">{children}</div>
        <div className="flex items-center gap-2 border-t border-divider px-4.5 py-3">
          {aside}
          <span className="flex-1" />
          <Button type="button" variant="ghost" disabled={saving && !!cancel} onClick={cancel?.onClick ?? onClose}>
            {cancel?.label ?? (submitLabel ? 'Cancel' : 'Close')}
          </Button>
          {submitLabel && <Button type="submit" disabled={saving}>{saving ? 'Saving…' : submitLabel}</Button>}
        </div>
      </form>
    </SidePanel>
  );
}

/** A labelled field in a side form. */
export function SideField({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor} className="text-detail font-semibold">{label}</Label>
      {children}
    </div>
  );
}
