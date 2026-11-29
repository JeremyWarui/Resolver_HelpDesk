import type { ReactNode } from 'react';
import { Wrench } from 'lucide-react';

/**
 * The frame every signed-out page sits in (N10): the sidebar's brown panel with
 * what Resolver is for on the left, the form on the right. Below `lg` the form
 * is the page.
 */
export function AuthShell({ title, description, children }: {
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh gap-2.5 bg-page p-2.5">
      <div className="relative hidden w-140 shrink-0 flex-col overflow-hidden rounded-sidebar bg-linear-to-b from-sidebar-from to-sidebar-to p-11 lg:flex">
        <div aria-hidden className="absolute -top-20 -right-20 size-80 rounded-full bg-[radial-gradient(circle,var(--color-lime)_0%,transparent_70%)] opacity-20" />
        <div className="flex items-center gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-lg bg-lime">
            <Wrench className="size-5 text-sidebar-from" aria-hidden />
          </span>
          <span className="text-brand font-extrabold text-white">Resolver</span>
        </div>
        <span className="flex-1" />
        <p className="text-hero font-extrabold text-white">Report it once.<br />Follow it to the fix.</p>
        <p className="mt-3.5 max-w-100 text-lead leading-normal text-sidebar-text">
          Maintenance requests for every KSG campus, from the first report to your rating.
        </p>
      </div>

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="flex w-95 max-w-full flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-title font-extrabold tracking-[-0.02em]">{title}</h1>
            <p className="text-sm text-text-muted">{description}</p>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
