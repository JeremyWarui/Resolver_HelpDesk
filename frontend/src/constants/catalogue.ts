// What a requester picks from: the trade, and the kind of place the fault is.
//
// Trades come from the seeded `Trade.code`; facility types from
// `FACILITY_TYPES` in `apps/facilities/models.py`. Adding either is a backend
// change first; an unknown trade code still renders here rather than waiting
// for a frontend release.

import {
  Hammer, BrickWall, Brush, Droplet, Zap, Wrench,
  Building2, BedDouble, Warehouse, Home, TreePine,
  type LucideIcon,
} from 'lucide-react';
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

// The codes, in the order the wizard draws their tiles, most-used first.
// Adding a type on this side is the code here and its tile in
// FACILITY_TILES below, which is keyed by FacilityTypeValue so the compiler
// points at the gap.
export const FACILITY_TYPE_CODES = [
  'office_block',
  'hostel',
  'building',
  'residential',
  'equipment',
  'grounds',
] as const;

export type FacilityTypeValue = (typeof FACILITY_TYPE_CODES)[number];

/** The wizard's tile per facility type. `label` is short: six tiles share a
 *  row. `hint` is the placeholder for where-in-it. */
interface FacilityTile {
  label: string;
  Icon: LucideIcon;
  hint: string;
}

export const FACILITY_TILES: Record<FacilityTypeValue, FacilityTile> = {
  office_block: { label: 'Office',     Icon: Building2, hint: 'e.g. Floor 2, Room 14' },
  hostel:       { label: 'Hostel',     Icon: BedDouble, hint: 'e.g. Room B-214' },
  building:     { label: 'Building',   Icon: Warehouse, hint: 'e.g. Main hall, rear entrance' },
  residential:  { label: 'Staff Qtrs', Icon: Home,      hint: 'e.g. Unit Q-12, ask for J. Mwangi' },
  equipment:    { label: 'Equipment',  Icon: Wrench,    hint: 'e.g. Plant room' },
  grounds:      { label: 'Grounds',    Icon: TreePine,  hint: 'e.g. Near gate B' },
};
