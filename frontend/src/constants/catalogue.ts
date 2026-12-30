// The icon of each trade, and the wording for each facility type.
// The codes match the server: `Trade.code`, and `FACILITY_TYPES` in `apps/org/models.py`.

import { Hammer, BrickWall, Brush, Droplet, Zap, Wrench, type LucideIcon } from 'lucide-react';
import type { Tone } from '@/constants/colors';

// ── Trades ────────────────────────────────────────────────────────────────────

interface TradeLook {
  icon: LucideIcon;
  tone: Tone;
}

/** Each trade's icon and tone, keyed on the seeded code. Read it through `tradeLook`. */
const TRADES: Record<string, TradeLook> = {
  PLUMB: { icon: Droplet,   tone: 'blue' },
  ELEC:  { icon: Zap,       tone: 'amber' },
  CARP:  { icon: Hammer,    tone: 'violet' },
  MAS:   { icon: BrickWall, tone: 'slate' },
  PAINT: { icon: Brush,     tone: 'pink' },
};

/** A trade's icon and tone. An unknown or missing code still renders, with a spanner in grey. */
export function tradeLook(code: string | null | undefined): TradeLook {
  return TRADES[code ?? ''] ?? { icon: Wrench, tone: 'grey' };
}

// ── Facility types ────────────────────────────────────────────────────────────

// In the order the facility picker shows them. A new code needs an entry in FACILITY_TILES below.
export const FACILITY_TYPE_CODES = [
  'building',
  'hostel',
  'office_block',
  'residential',
  'equipment',
  'grounds',
] as const;

export type FacilityTypeValue = (typeof FACILITY_TYPE_CODES)[number];

/** What the request sheet asks of a facility of each type. */
interface FacilityTile {
  /** The location field's label: what "where in it" means here. */
  where: string;
  /** Its placeholder. */
  hint: string;
  /** The picker's heading over facilities of the type. */
  group: string;
  /** "12, 14" names two rooms, so two jobs. Elsewhere a comma is just part of the place. */
  splits?: true;
  /** What the catalogue's Shown in calls the type, and where it sits among them. */
  shown: string;
  shownRank: number;
}

export const FACILITY_TILES: Record<FacilityTypeValue, FacilityTile> = {
  building:     { where: 'Area',   hint: 'e.g. Cold room',            group: 'Buildings', shown: 'Building', shownRank: 3 },
  hostel:       { where: 'Room',   hint: 'e.g. 12, 14',               group: 'Hostels', splits: true, shown: 'Hostel', shownRank: 1 },
  office_block: { where: 'Office', hint: 'e.g. 2nd floor, Office 12', group: 'Office blocks', shown: 'Office block', shownRank: 4 },
  // The tenant, for access; the house number goes in the description.
  residential:  { where: 'Tenant', hint: 'Tenant name',               group: 'Staff quarters', shown: 'Staff quarters', shownRank: 2 },
  equipment:    { where: 'Item',   hint: 'e.g. Generator 2',          group: 'Equipment', shown: 'Equipment', shownRank: 6 },
  grounds:      { where: 'Spot',   hint: 'e.g. Near the main gate',   group: 'Grounds / field', shown: 'Grounds', shownRank: 5 },
};

/** The facility types in the order the catalogue's Shown in offers them, each with its name there. */
export const SHOWN_IN = [...FACILITY_TYPE_CODES]
  .sort((a, b) => FACILITY_TILES[a].shownRank - FACILITY_TILES[b].shownRank)
  .map((code) => ({ code, label: FACILITY_TILES[code].shown }));
