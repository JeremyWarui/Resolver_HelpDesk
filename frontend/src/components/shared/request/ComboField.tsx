// A field to type into, with the matching choices listed under it.

import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export interface ComboGroup<T> {
  heading: string;
  items: T[];
}

export function ComboField<T extends { id: number }>({
  id, label, value, unmatched = '', placeholder, invalid, className, groups, none, render, onType, onPick, onNext, onPaste,
}: {
  id: string;
  label: string;
  /** What is chosen, as the field shows it; empty when nothing is. */
  value: string;
  /** Words typed earlier that matched nothing yet. They stay in the field and go on searching. */
  unmatched?: string;
  placeholder: string;
  invalid?: boolean;
  className: string;
  /** The choices for what is typed, grouped; an empty group is not drawn. */
  groups: (typed: string) => ComboGroup<T>[];
  /** What the list says with no choices. */
  none: string;
  /** A choice's name, and what sits at its right. */
  render: (item: T) => [name: string, aside: string];
  /** Called as the field is typed in, with a choice made before undone by it. */
  onType: (text: string) => void;
  /** The choice made, and what was typed to find it. */
  onPick: (item: T, typed: string) => void;
  /** Enter on a field already filled. */
  onNext?: () => void;
  onPaste?: (e: ClipboardEvent<HTMLInputElement>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const typed = (text ?? (value ? '' : unmatched)).trim();
  const shown = open ? groups(typed).filter((g) => g.items.length) : [];
  const options = shown.flatMap((g) => g.items);
  const at = Math.min(active, options.length - 1);
  const optionId = (item: T) => `${id}-option-${item.id}`;

  const show = () => { setActive(0); setOpen(true); };
  const close = () => { setOpen(false); setText(null); };
  const pick = (item: T) => { onPick(item, typed); close(); };
  const move = (to: number) => {
    setActive(to);
    document.getElementById(optionId(options[to]))?.scrollIntoView({ block: 'nearest' });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) show();
      else if (options.length) move(Math.max(0, Math.min(options.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (open && options[at]) pick(options[at]);
      else if (value) onNext?.();
      else show();
    } else if (e.key === 'Tab' && !e.shiftKey && open && text?.trim() && options[at]) {
      e.preventDefault();
      pick(options[at]);
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={(next) => !next && setOpen(false)}>
      <PopoverAnchor asChild>
        <input
          ref={input} id={id} type="text" role="combobox" autoComplete="off"
          aria-label={label} aria-expanded={open} aria-autocomplete="list" aria-controls={`${id}-options`}
          aria-activedescendant={open && options[at] ? optionId(options[at]) : undefined} aria-invalid={invalid || undefined}
          placeholder={placeholder} title={value || undefined} value={text ?? (value || unmatched)} className={className}
          onClick={() => !open && show()}
          onChange={(e) => { setText(e.target.value); show(); onType(e.target.value); }}
          onKeyDown={onKeyDown} onBlur={close} onPaste={onPaste}
        />
      </PopoverAnchor>
      <PopoverContent align="start"
        onOpenAutoFocus={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()}
        // The field is the anchor, not the list: a press in it is not leaving.
        onInteractOutside={(e) => { if (input.current?.contains(e.target as Node)) e.preventDefault(); }}
        // A press on the list keeps the field focused.
        onMouseDown={(e) => e.preventDefault()}
        className="w-(--radix-popper-anchor-width) max-w-[calc(100vw-2rem)] min-w-85 p-1.5">
        <div id={`${id}-options`} role="listbox" aria-label={label} className="max-h-75 overflow-y-auto">
          {shown.length === 0 && <p className="px-2.5 py-2 text-ui text-text-muted">{none}</p>}
          {shown.map((g) => (
            <div key={g.heading} role="group" aria-label={g.heading}>
              <p className="px-2.5 pt-1.5 pb-1 text-ui font-semibold text-text-muted">{g.heading}</p>
              {g.items.map((item) => {
                const i = options.indexOf(item);
                const [name, aside] = render(item);
                return (
                  <div key={item.id} id={optionId(item)} role="option" aria-selected={i === at}
                    onMouseMove={() => setActive(i)} onClick={() => pick(item)}
                    className={cn('flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm', i === at && 'bg-row-selected')}>
                    <span className="min-w-0 flex-1">{name}</span>
                    <span className="shrink-0 text-ui text-text-muted">{aside}</span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
