import { Info, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TONE } from '@/constants/colors';
import { cn } from '@/lib/utils';

/** In place of something that could not be shown: what, why, and a way to try again when trying may help. */
export function LoadFailed({ title, body = 'Check your connection.', retry }: { title: string; body?: string; retry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-7 py-10 text-center">
      <span className="inline-flex size-14 items-center justify-center rounded-2xl bg-pill-overdue-bg text-tone-red"><Info className="size-6.5" aria-hidden /></span>
      <span className="text-base leading-natural font-bold text-text">{title}</span>
      <span className="max-w-75 text-ui leading-normal text-text-muted">{body}</span>
      {retry && <Button onClick={retry}>Try again</Button>}
    </div>
  );
}

/** A card in place of a page's work when there is none: what that means, and what comes next. */
export function Idle({ title, body }: { title: string; body: string }) {
  return (
    <section className="flex flex-col items-center rounded-lg border border-card-border bg-card px-5 py-8.5 text-center">
      <span className={cn('mb-3 inline-flex size-11.5 items-center justify-center rounded-full', TONE.green.tile)}><Wrench className="size-5.5" aria-hidden /></span>
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="mt-1 text-lead text-text-muted">{body}</p>
    </section>
  );
}

/** Placeholder rows while a list loads, with what is loading said underneath. */
export function SkeletonRows({ label, className }: { label: string; className?: string }) {
  return (
    <div role="status" className={cn('flex flex-col gap-3.5 p-4.5', className)}>
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="flex animate-pulse items-center gap-3" aria-hidden>
          <span className="h-3 w-27.5 rounded-md bg-chip-border" />
          <span className="h-3 flex-1 rounded-md bg-chip-border" />
          <span className="h-5 w-17.5 rounded-full bg-chip-border" />
        </div>
      ))}
      <span className="text-center text-xs leading-natural text-text-muted">{label}</span>
    </div>
  );
}
