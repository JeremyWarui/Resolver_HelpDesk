import { cn } from '@/lib/utils';
import { rovingKeyDown } from '@/utils/roving';

interface Tab<K extends string> {
  key: K;
  label: string;
  /** A count after the label; zero shows none. */
  count?: number;
}

/**
 * An underlined row of tabs over one panel. Arrow keys move along it and only
 * the chosen tab is a Tab stop. `panelId` names the panel the tabs control.
 */
export function TabBar<K extends string>({ tabs, active, onSelect, panelId, label, className }: {
  tabs: Tab<K>[];
  active: K;
  onSelect: (key: K) => void;
  panelId: string;
  /** What the row of tabs chooses, for screen readers. */
  label: string;
  className?: string;
}) {
  const keys = tabs.map((t) => t.key);
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn('flex shrink-0 gap-5 overflow-x-auto border-b border-divider px-4.5 text-ui font-semibold [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', className)}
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
              '-mb-px shrink-0 border-b-2 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              selected ? 'border-text text-text' : 'border-transparent text-text-muted hover:text-text',
            )}
          >
            {text}{count ? <span className="tabular-nums"> {count > 99 ? '99+' : count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
