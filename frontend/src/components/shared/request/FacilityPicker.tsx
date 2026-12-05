// The one facility field: type to search, recent facilities first, the rest
// grouped by type. Picking one sets the facility and so its type.

import type { ReactNode } from 'react';
import { MapPin } from 'lucide-react';
import { marked } from '@/components/shared/request/match';
import { SearchPicker } from '@/components/shared/request/SearchPicker';
import { FACILITY_TILES, FACILITY_TYPE_CODES } from '@/constants/catalogue';
import type { Facility } from '@/types';

/** How many recent facilities lead the list. */
const RECENT = 3;
const DAY = 86_400_000;

/** "used today", "used yesterday", "used 3 days ago". */
function usedAgo(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / DAY);
  return days <= 0 ? 'used today' : days === 1 ? 'used yesterday' : `used ${days} days ago`;
}

export function FacilityPicker({ facilities, value, onPick }: {
  /** Every facility at the requester's campus. */
  facilities: Facility[];
  value: number | null;
  onPick: (facility: Facility) => void;
}) {
  const chosen = facilities.find((f) => f.id === value);

  const groups = (query: string) => {
    const hits = facilities.filter((f) => f.name.toLowerCase().includes(query));
    const recent = hits.filter((f) => f.last_used_at)
      .sort((a, b) => b.last_used_at!.localeCompare(a.last_used_at!)).slice(0, RECENT);
    const rest = hits.filter((f) => !recent.includes(f));
    return [
      { heading: 'Recent', items: recent },
      ...FACILITY_TYPE_CODES.map((code) => ({ heading: FACILITY_TILES[code].group, items: rest.filter((f) => f.facility_type_code === code) })),
    ];
  };

  return (
    <SearchPicker
      label="Facility" idPrefix="facility" listLabel="Facilities" placeholder="Search facilities" prompt="Choose a facility"
      chosen={chosen ? <><span className="truncate font-semibold">{chosen.name}</span><TypePill>{chosen.facility_type_name}</TypePill></> : null}
      triggerClassName="gap-2" optionClassName="gap-2.5 py-2" listClassName="w-(--radix-popper-anchor-width)"
      groups={groups}
      empty={(q) => `No facility matches “${q}”.`}
      renderOption={(f, query, g) => (
        <>
          <MapPin className="size-3.5 shrink-0 text-text-muted" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{marked(f.name, query)}</span>
          <TypePill>{f.facility_type_name}</TypePill>
          <span className="w-23 shrink-0 truncate text-right text-micro text-text-muted">
            {g.heading === 'Recent' && f.last_used_at ? usedAgo(f.last_used_at) : f.detail}
          </span>
        </>
      )}
      onPick={(f) => onPick(f)}
      footer={() => <span className="flex-1">Type to search all {facilities.length} facilities · ↑↓ to move · Enter to pick</span>}
    />
  );
}

function TypePill({ children }: { children: ReactNode }) {
  return <span className="shrink-0 rounded-full bg-subtle px-2 py-px text-micro font-semibold text-text-label">{children}</span>;
}
