import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { rovingKeyDown } from '@/utils/roving';

interface Tab<K extends string> {
  key: K;
  label: string;
  /** A count in brackets after the label; none until it is known. */
  count?: number;
}

/** A row of tabs over one panel, the open one in green. Arrow keys move along it, and a row that scrolls keeps the open one in sight. `panelId` names the panel. */
export function TabBar<K extends string>({ tabs, active, onSelect, panelId, label, boxed, className }: {
  tabs: Tab<K>[];
  active: K;
  onSelect: (key: K) => void;
  panelId: string;
  /** What the row of tabs chooses, for screen readers. */
  label: string;
  /** Each tab in a box of its own, as above a ticket table; otherwise the open one is underlined. */
  boxed?: boolean;
  className?: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  const keys = tabs.map((t) => t.key);

  useEffect(() => {
    const box = row.current?.getBoundingClientRect();
    const tab = row.current?.querySelector('[aria-selected="true"]')?.getBoundingClientRect();
    if (box && tab && (tab.left < box.left || tab.right > box.right)) row.current!.scrollLeft += tab.left + tab.width / 2 - (box.left + box.width / 2);
  }, [active, tabs.length]);

  return (
    <div
      ref={row}
      role="tablist"
      aria-label={label}
      className={cn('flex shrink-0 gap-2 overflow-x-auto border-b border-divider px-2 text-lead [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', className)}
    >
      {tabs.map(({ key, label: text, count }) => {
        const selected = active === key;
        return (
          <button
            key={key}
            id={`${panelId}-tab-${key}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(key)}
            onKeyDown={(e) => rovingKeyDown(e, keys, active, onSelect)}
            className={cn(
              'group relative shrink-0 whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
              boxed ? 'h-10 rounded-sm border px-3.5' : 'h-11 px-2.5',
              selected ? 'font-bold text-action' : 'font-medium text-text-body hover:text-action',
              boxed && (selected ? 'border-action bg-nav-hover inset-ring inset-ring-action' : 'border-control-border bg-card hover:bg-subtle'),
              !boxed && selected && 'after:absolute after:inset-x-0 after:bottom-0 after:h-0.75 after:rounded-t-xs after:bg-action',
            )}
          >
            {!boxed && !selected && (
              <span aria-hidden className="absolute inset-x-0 inset-y-1.5 rounded-sm bg-subtle opacity-0 transition-opacity duration-150 group-hover:opacity-100 motion-reduce:transition-none" />
            )}
            <span className="relative">{text}{count != null && <span className="tabular-nums"> ({count})</span>}</span>
          </button>
        );
      })}
    </div>
  );
}
