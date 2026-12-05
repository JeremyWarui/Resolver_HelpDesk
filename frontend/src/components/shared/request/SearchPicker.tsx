// A field that opens into a search box over a grouped list: type to narrow it,
// ↑↓ to move, Enter or a click to pick. The facility and issue fields are both one.

import { useRef, useState, type ReactNode, type Ref } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { FIELD } from '@/components/shared/forms/field';

interface PickerGroup<T> {
  heading: string;
  items: T[];
}

export function SearchPicker<T extends { id: number }>({
  label, idPrefix, listLabel, placeholder, prompt, chosen, invalid, triggerRef, triggerClassName, optionClassName, listClassName,
  groups, empty, renderOption, onPick, onSearch, footer,
}: {
  /** Names the field, closed and open. */
  label: string;
  /** Starts the listbox's id and each option's. */
  idPrefix: string;
  listLabel: string;
  placeholder: string;
  /** What the closed field says with nothing chosen. */
  prompt: string;
  /** What the closed field shows for the value chosen, or null. */
  chosen: ReactNode;
  invalid?: boolean;
  triggerRef?: Ref<HTMLButtonElement>;
  /** The closed field's gap between its parts. */
  triggerClassName: string;
  /** An option row's gap and padding. */
  optionClassName: string;
  /** The open list's width. */
  listClassName: string;
  /** The options for what is typed, grouped; an empty group is not drawn. */
  groups: (query: string) => PickerGroup<T>[];
  empty: (query: string) => string;
  renderOption: (item: T, query: string, group: PickerGroup<T>) => ReactNode;
  /** `byKey` when Enter picked it. */
  onPick: (item: T, byKey: boolean) => void;
  /** Called when the field opens or closes and when the search changes. */
  onSearch?: () => void;
  /** The line under the list; `restart` empties the search and goes back to the top. */
  footer: (restart: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const field = useRef<HTMLDivElement>(null);
  const query = q.trim().toLowerCase();
  const shown = groups(query).filter((g) => g.items.length);
  const options = shown.flatMap((g) => g.items);
  const optionId = (item: T) => `${idPrefix}-${item.id}`;

  const restart = () => { setQ(''); setActive(0); };
  const show = (next: boolean) => { setOpen(next); restart(); onSearch?.(); };
  const pick = (item: T, byKey: boolean) => { onPick(item, byKey); show(false); };

  return (
    <Popover open={open} onOpenChange={show}>
      <PopoverAnchor asChild>
        <div ref={field} className="min-w-0 flex-1">
          {open ? (
            <label className={cn(FIELD, 'flex items-center gap-2 border border-ring bg-card px-2.5 ring-3 ring-ring/50')}>
              <Search className="size-3.75 shrink-0 text-text-muted" aria-hidden />
              <input
                autoFocus
                role="combobox"
                aria-expanded
                aria-controls={`${idPrefix}-options`}
                aria-label={label}
                aria-activedescendant={options[active] ? optionId(options[active]) : undefined}
                value={q}
                onChange={(e) => { setQ(e.target.value); setActive(0); onSearch?.(); }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, options.length - 1)); }
                  else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
                  else if (e.key === 'Enter') { e.preventDefault(); if (options[active]) pick(options[active], true); }
                }}
                placeholder={placeholder}
                className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-text-muted"
              />
            </label>
          ) : (
            <button ref={triggerRef} type="button" aria-label={label} aria-invalid={invalid || undefined} onClick={() => show(true)}
              className={cn(FIELD, 'flex w-full items-center border bg-card px-2.5 text-left', triggerClassName)}>
              {chosen ?? <span className="text-text-muted">{prompt}</span>}
              <span className="flex-1" />
              <ChevronDown className="size-3.5 shrink-0 text-text-muted" aria-hidden />
            </button>
          )}
        </div>
      </PopoverAnchor>
      <PopoverContent align="start" onOpenAutoFocus={(e) => e.preventDefault()}
        // The search box is the anchor, not the list: typing in it is not leaving.
        onInteractOutside={(e) => { if (field.current?.contains(e.target as Node)) e.preventDefault(); }}
        className={cn('rounded-xl p-0 pt-1 pb-2', listClassName)}>
        <div id={`${idPrefix}-options`} role="listbox" aria-label={listLabel} className="max-h-90 overflow-y-auto">
          {shown.length === 0 && <p className="px-3 py-2 text-ui text-text-muted">{empty(q)}</p>}
          {shown.map((g) => (
            <div key={g.heading} role="group" aria-label={g.heading}>
              <p className="px-3 pt-2 pb-1 text-micro font-bold tracking-[0.06em] text-text-quiet uppercase">{g.heading}</p>
              {g.items.map((item) => {
                const i = options.indexOf(item);
                return (
                  <div key={item.id} id={optionId(item)} role="option" aria-selected={i === active}
                    onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); pick(item, false); }}
                    className={cn('mx-1 flex cursor-pointer items-center rounded-lg px-3 text-ui', optionClassName, i === active && 'bg-row-selected')}>
                    {renderOption(item, query, g)}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <p className="mx-3 mt-1.5 flex items-center gap-2 border-t border-divider pt-2 text-xs text-text-muted">{footer(restart)}</p>
      </PopoverContent>
    </Popover>
  );
}
