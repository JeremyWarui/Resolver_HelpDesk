import { cn } from '@/lib/utils';

/** Where the bulk bar and result toast float: centred on the page beside the sidebar, whichever width it has. */
export function floatingBarClass(sidebarOpen: boolean): string {
  return cn('fixed bottom-5 left-1/2 z-40 -translate-x-1/2 rounded-xl border border-control-border bg-card text-ui text-text shadow-float', sidebarOpen ? 'sm:ml-30.75' : 'sm:ml-9');
}
