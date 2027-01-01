// A request being written: one row for each problem. A row naming several hostel rooms becomes a row for each.

import { FACILITY_TILES, type FacilityTypeValue } from '@/constants/catalogue';
import { bestMatch, type Problem } from '@/components/shared/request/problems';
import type { Facility, JobCardJobPayload } from '@/types';

export interface RequestRow {
  key: number;
  facilityId: number | null;
  itemId: number | null;
  /** The section chosen before the issue, which narrows the issues offered. Once there is an issue, its own section counts. */
  tradeCode: string;
  /** What was typed for the issue, until one is picked. */
  typed: string;
  /** Where in the facility, as its type asks: a room, an office, a tenant. */
  where: string;
  description: string;
  files: File[];
  /** The row this one was split from. */
  from?: number;
}

/** A cell that can still need something. */
export type Field = 'building' | 'issue' | 'where' | 'description';

/** A part of a row the focus can be moved to. */
export type Spot = Field | 'remove';

/** The most jobs one card holds. Mirrors `MAX_JOBS_PER_CARD` in `apps/tickets/serializers.py`. */
export const MAX_ROWS = 20;

let seq = 0;
export const newRow = (from: Partial<RequestRow> = {}): RequestRow =>
  ({ facilityId: null, itemId: null, tradeCode: '', typed: '', where: '', description: '', files: [], ...from, key: ++seq });

/** The id of a part of a row, which is how the focus is moved to it. */
export const cellId = (key: number, field: Spot) => `${field}-${key}`;

/** Nothing said about a problem yet. A place on its own, carried from the row above, is not a request. */
export const isBlank = (r: RequestRow) => r.itemId == null && !r.typed.trim() && !r.description.trim() && r.files.length === 0;

/** The first cell a row still needs; null when it can go. `describe` says whether its issue needs a description. */
export function gapIn(r: RequestRow, describe: (itemId: number) => boolean): Field | null {
  if (r.facilityId == null) return 'building';
  if (r.itemId == null) return 'issue';
  if (!r.where.trim()) return 'where';
  return describe(r.itemId) && !r.description.trim() ? 'description' : null;
}

/** "12", "14B" or "3-07": a number with no word saying what it numbers. "2nd" is a word. */
const BARE_NUMBER = /^\d+(-\d+)*-?[A-Za-z]?$/;

/** The rooms in "Room 12, 14 and 15". A bare number borrows the first room's words. A part with no number in it makes the whole one place: "Ground floor, Room 3". */
function splitRooms(text: string): string[] {
  const parts = text.split(/,|&|\band\b/i).map((p) => p.trim()).filter(Boolean);
  if (!parts.every((p) => /\d/.test(p))) return [text.trim()].filter(Boolean);
  const prefix = parts[0]?.match(/^(.*\s)[^\s]*\d[^\s]*$/)?.[1] ?? '';
  return [...new Set(parts.map((p, i) => (i > 0 && prefix && BARE_NUMBER.test(p) ? prefix + p : p)))];
}

/**
 * The places a cell names: each room in a hostel, the one place anywhere else. A bare number takes the word its
 * facility's places go by, so "12" in a hostel is Room 12 to everyone who reads the job. A tenant is a name, left as written.
 */
function placesIn(where: string, type: FacilityTypeValue): string[] {
  const tile = FACILITY_TILES[type];
  const places = tile.splits ? splitRooms(where) : [where.trim()].filter(Boolean);
  return type === 'residential' ? places : places.map((p) => (BARE_NUMBER.test(p) ? `${tile.where} ${p}` : p));
}

/** The rows with each place written out, and a row for each room named. A blank row is left as it is. */
export function settled(rows: RequestRow[], typeOf: (facilityId: number | null) => FacilityTypeValue | undefined): RequestRow[] {
  return rows.flatMap((r) => {
    const type = typeOf(r.facilityId);
    const places = type && !isBlank(r) ? placesIn(r.where, type) : [];
    if (places.length === 0) return [r];
    return places.map((where, i) => (i ? newRow({ ...r, where, from: r.key }) : r.where === where ? r : { ...r, where }));
  });
}

const ROOMS = String.raw`\d+[a-z]?(?:\s*(?:,|&|and)\s*\d+[a-z]?)*`;
const ROOM_FIRST = new RegExp(String.raw`^(?:rooms?|rm\.?)?\s*(${ROOMS})(?![a-z0-9])[\s:.)–-]*(.+)$`, 'i');
const ROOM_LAST = new RegExp(String.raw`^(.+?)[\s,–-]+(?:in\s+)?(?:rooms?|rm\.?)\s*(${ROOMS})$`, 'i');

/** A row for each line of a pasted list, "12 tap dripping" or "tap dripping, room 12". Words that leave any doubt about the issue are kept as the description. */
export function rowsFrom(text: string, facility: Facility | undefined, problems: Problem[]): RequestRow[] {
  const lines = text.split('\n').map((line) => line.replace(/\t/g, ' ').trim()).filter(Boolean);
  return lines.map((line) => {
    const first = line.match(ROOM_FIRST);
    const last = first ? null : line.match(ROOM_LAST);
    const said = first?.[2] ?? last?.[1] ?? line;
    const best = bestMatch(problems, said, facility?.facility_type_code);
    return newRow({
      facilityId: facility?.id ?? null,
      where: first?.[1] ?? last?.[2] ?? '',
      itemId: best?.problem.id ?? null,
      typed: best ? '' : said,
      description: best?.sure ? '' : said,
    });
  });
}

/** The jobs in the rows, in order. At Staff Quarters the place is the tenant's name. */
export const toJobs = (rows: RequestRow[]): JobCardJobPayload[] => rows.map((r) => ({
  service_item: r.itemId!, description: r.description.trim(), location: { facility: r.facilityId!, detail: r.where.trim() },
}));
