import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** The strip that takes the filters' place while rows are ticked: how many, and what can be done to them. */
export function SelectionStrip({ count, onClear, children }: { count: number; onClear: () => void; children: ReactNode }) {
  return (
    <div role="toolbar" aria-label="Bulk actions" className="flex min-h-10.5 flex-wrap items-center gap-2 rounded-sm bg-row-strip py-1.5 pr-1.5 pl-3.5 whitespace-nowrap">
      <span className="flex-1 text-sm font-semibold">{count} selected</span>
      {children}
      <Button variant="ghost" size="icon" onClick={onClear} aria-label="Clear selection" className="size-8 text-text-muted"><X /></Button>
    </div>
  );
}
