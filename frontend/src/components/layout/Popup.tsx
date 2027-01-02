import { useState, type FormEvent, type ReactNode } from 'react';
import { Content, Description, Overlay, Portal, Root, Title } from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Over the page's right side, or in its middle at one of four widths. */
const SHAPE = {
  side: 'inset-y-0 right-0 w-130 shadow-side max-sm:w-full',
  small: 'w-120',
  medium: 'w-160',
  job: 'w-245',
  wide: 'w-260',
} as const;
const MIDDLE = 'top-1/2 left-1/2 max-h-[calc(100dvh-2rem)] max-w-[calc(100%-2rem)] -translate-1/2 overflow-hidden rounded-xl shadow-dialog max-sm:max-h-[calc(100dvh-1.5rem)] max-sm:max-w-[calc(100%-1.5rem)]';

interface PopupProps {
  title: ReactNode;
  /** The line under the title. */
  sub?: ReactNode;
  shape?: keyof typeof SHAPE;
  onClose: () => void;
  /** Makes it a form, sent by the footer's submit button. */
  onSubmit?: () => void;
  /** The buttons at its foot, from the right. */
  footer: ReactNode;
  /** Leaves the padding and the scrolling to what it holds. */
  bare?: boolean;
  children?: ReactNode;
}

/** Every layer over a page: a record at the side, or a dialog in the middle. Escape and a press outside close it. */
export function Popup({ title, sub, shape = 'side', onClose, onSubmit, footer, bare = false, children }: PopupProps) {
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  const inside = (
    <>
      <header className="flex shrink-0 items-start gap-3 border-b border-card-border py-3 pr-3.5 pl-5">
        <div className="min-w-0 flex-1 py-1">
          <Title className={cn('leading-snug font-bold tracking-[-0.01em] outline-none', shape === 'side' ? 'text-phone-title' : 'text-brand')}>{title}</Title>
          {sub && <Description asChild><div className="mt-1 text-sm text-text-muted">{sub}</div></Description>}
        </div>
        <Button type="button" variant="ghost" size="icon" aria-label="Close" onClick={onClose}><X className="size-5" /></Button>
      </header>
      {children && <div className={cn('min-h-0 flex-1', bare ? 'flex flex-col' : 'flex flex-col gap-4 overflow-y-auto px-5 py-4.5 *:shrink-0')}>{children}</div>}
      <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-card-border px-5 py-3">{footer}</footer>
    </>
  );
  const send = (e: FormEvent) => { e.preventDefault(); e.stopPropagation(); onSubmit!(); };
  return (
    <Root open onOpenChange={(open) => !open && onClose()}>
      <Portal>
        <Overlay className="fixed inset-0 z-50 bg-scrim" />
        <Content
          {...(!sub && { 'aria-describedby': undefined })}
          // A press on a row beneath is a React event of that row too, as the popup is its child.
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          // A form starts at its first field.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            const popup = e.currentTarget as HTMLElement;
            (popup.querySelector<HTMLElement>('form :is(input,textarea,[role=combobox])') ?? popup).focus();
          }}
          onCloseAutoFocus={(e) => { e.preventDefault(); opener?.focus(); }}
          // A message over the popup is not outside it: its Undo leaves the popup open.
          onPointerDownOutside={(e) => { if ((e.target as Element).closest('[data-sonner-toaster]')) e.preventDefault(); }}
          className={cn('fixed z-50 flex flex-col bg-card outline-none', shape !== 'side' && MIDDLE, SHAPE[shape])}>
          {onSubmit ? <form onSubmit={send} noValidate className="flex min-h-0 flex-1 flex-col">{inside}</form> : inside}
        </Content>
      </Portal>
    </Root>
  );
}

/** Cancel, then the button that sends the form. `left` sits at the other end. */
export function PopupActions({ onCancel, submit, busy, disabled, danger, left }: {
  onCancel: () => void;
  submit: string;
  busy?: boolean;
  disabled?: boolean;
  danger?: boolean;
  left?: ReactNode;
}) {
  return (
    <>
      {left && <span className="mr-auto flex gap-2.5">{left}</span>}
      <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button>
      <Button type="submit" variant={danger ? 'destructive' : 'default'} disabled={busy || disabled}>{submit}</Button>
    </>
  );
}

/** A heading over part of a popup. */
export function PopupSection({ title, children }: { title: string; children: ReactNode }) {
  return <section aria-label={title}><h3 className="mb-1.5 text-lead font-bold">{title}</h3>{children}</section>;
}

/** Rows in a box of their own. */
export const BoxedRows = ({ children }: { children: ReactNode }) => <div className="overflow-hidden rounded-md border border-divider">{children}</div>;

/** A record's four figures, in a row at the top of its panel. */
export function SmallFigures({ figures }: { figures: { label: string; value: ReactNode; bad?: boolean }[] }) {
  return (
    <dl className="grid auto-cols-fr grid-flow-col overflow-hidden rounded-md border border-divider">
      {figures.map((f) => (
        <div key={f.label} className="border-l border-divider px-3 py-2.5 first:border-l-0">
          <dt className="text-detail text-text-muted">{f.label}</dt>
          <dd className={cn('text-phone-title font-bold tabular-nums', f.bad && 'text-pill-critical')}>{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}
