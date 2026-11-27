// The one facility field: type to search, recent facilities first, the rest
// grouped by type. Picking one sets the facility and so its type.

import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, MapPin, Search } from 'lucide-react';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { FACILITY_TILES, FACILITY_TYPE_CODES } from '@/constants/catalogue';
import { FIELD } from '@/components/shared/request/IssueRow';
import type { Facility } from '@/types';

/** How many recent facilities lead the list. */
const RECENT = 3;
const DAY = 86_400_000;

/** "used today", "used yesterday", "used 3 days ago". */
function usedAgo(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / DAY);
  return days <= 0 ? 'used today' : days === 1 ? 'used yesterday' : `used ${days} days ago`;
}

/** The name, with the part that matches what was typed marked. */
function marked(name: string, q: string): ReactNode {
  const at = q ? name.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (at < 0) return name;
  return <>{name.slice(0, at)}<mark className="rounded-xs bg-highlight font-bold text-inherit">{name.slice(at, at + q.length)}</mark>{name.slice(at + q.length)}</>;
}

export function FacilityPicker({ facilities, value, onPick }: {
  /** Every facility at the requester's campus. */
  facilities: Facility[];
  value: number | null;
  onPick: (facility: Facility) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const field = useRef<HTMLDivElement>(null);
  const chosen = facilities.find((f) => f.id === value);

  const groups = useMemo(() => {
    const hits = facilities.filter((f) => f.name.toLowerCase().includes(q.trim().toLowerCase()));
    const recent = hits.filter((f) => f.last_used_at)
      .sort((a, b) => b.last_used_at!.localeCompare(a.last_used_at!)).slice(0, RECENT);
    const rest = hits.filter((f) => !recent.includes(f));
    return [
      { heading: 'Recent', items: recent },
      ...FACILITY_TYPE_CODES.map((code) => ({ heading: FACILITY_TILES[code].group, items: rest.filter((f) => f.facility_type_code === code) })),
    ].filter((g) => g.items.length);
  }, [facilities, q]);
  const options = groups.flatMap((g) => g.items);

  const show = (next: boolean) => {
    setOpen(next);
    setQ('');
    setActive(0);
  };
  const pick = (f: Facility) => {
    onPick(f);
    show(false);
  };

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
                aria-controls="facility-options"
                aria-label="Facility"
                aria-activedescendant={options[active] ? `facility-${options[active].id}` : undefined}
                value={q}
                onChange={(e) => { setQ(e.target.value); setActive(0); }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, options.length - 1)); }
                  else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
                  else if (e.key === 'Enter') { e.preventDefault(); if (options[active]) pick(options[active]); }
                }}
                placeholder="Search facilities"
                className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-text-muted"
              />
            </label>
          ) : (
            <button type="button" aria-label="Facility" onClick={() => show(true)}
              className={cn(FIELD, 'flex w-full items-center gap-2 border bg-card px-2.5 text-left')}>
              {chosen ? (
                <>
                  <span className="truncate font-semibold">{chosen.name}</span>
                  <TypePill>{chosen.facility_type_name}</TypePill>
                </>
              ) : <span className="text-text-muted">Choose a facility</span>}
              <span className="flex-1" />
              <ChevronDown className="size-3.5 shrink-0 text-text-muted" aria-hidden />
            </button>
          )}
        </div>
      </PopoverAnchor>
      <PopoverContent align="start" onOpenAutoFocus={(e) => e.preventDefault()}
        // The search box is the anchor, not the list: typing in it is not leaving.
        onInteractOutside={(e) => { if (field.current?.contains(e.target as Node)) e.preventDefault(); }}
        className="w-(--radix-popper-anchor-width) rounded-xl p-0 pt-1 pb-2">
        <div id="facility-options" role="listbox" aria-label="Facilities" className="max-h-90 overflow-y-auto">
          {groups.length === 0 && <p className="px-3 py-2 text-ui text-text-muted">No facility matches “{q}”.</p>}
          {groups.map((g) => (
            <div key={g.heading} role="group" aria-label={g.heading}>
              <p className="px-3 pt-2 pb-1 text-micro font-bold tracking-[0.06em] text-text-quiet uppercase">{g.heading}</p>
              {g.items.map((f) => {
                const i = options.indexOf(f);
                return (
                  <div key={f.id} id={`facility-${f.id}`} role="option" aria-selected={i === active}
                    onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); pick(f); }}
                    className={cn('mx-1 flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-ui', i === active && 'bg-row-selected')}>
                    <MapPin className="size-3.5 shrink-0 text-text-muted" aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{marked(f.name, q.trim())}</span>
                    <TypePill>{f.facility_type_name}</TypePill>
                    <span className="w-23 shrink-0 truncate text-right text-micro text-text-muted">
                      {g.heading === 'Recent' && f.last_used_at ? usedAgo(f.last_used_at) : f.detail}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <p className="mx-3 mt-1.5 border-t border-divider pt-2 text-xs text-text-muted">
          Type to search all {facilities.length} facilities · ↑↓ to move · Enter to pick
        </p>
      </PopoverContent>
    </Popover>
  );
}

function TypePill({ children }: { children: ReactNode }) {
  return <span className="shrink-0 rounded-full bg-subtle px-2 py-px text-micro font-semibold text-text-label">{children}</span>;
}
