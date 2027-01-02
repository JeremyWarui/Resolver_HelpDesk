import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { rovingKeyDown } from '@/utils/roving';

interface Tab<K extends string> {
  key: K;
  label: string;
  /** A count in brackets after the label; none until it is known. */
  count?: number;
}

/** The tabs in a page's band, each in a box of its own, the open one in green. Arrow keys move along it, and a row that scrolls keeps the open one in sight. `panelId` names the panel. */
export function TabBar<K extends string>({ tabs, active, onSelect, panelId, label, className }: {
  tabs: Tab<K>[];
  active: K;
  onSelect: (key: K) => void;
  panelId: string;
  /** What the row of tabs chooses, for screen readers. */
  label: string;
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
      className={cn('flex min-w-0 flex-1 gap-2 overflow-x-auto text-lead [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', className)}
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
              'shrink-0 whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
              'h-10 rounded-sm border px-3.5',
              selected ? 'border-action bg-nav-hover font-bold text-action inset-ring inset-ring-action' : 'border-control-border bg-card font-medium text-text-body hover:bg-subtle hover:text-action',
            )}
          >
            {text}{count != null && <span className="tabular-nums"> ({count})</span>}
          </button>
        );
      })}
    </div>
  );
}
