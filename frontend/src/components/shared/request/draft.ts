// A request being written: kinds of work, each with its facilities, each with
// its issues. One issue in several hostel rooms is several jobs.

import { FACILITY_TILES, type FacilityTypeValue } from '@/constants/catalogue';
import type { JobCardJobPayload } from '@/types';

export interface IssueDraft {
  key: number;
  itemId: number | null;
  /** Where in the facility, as its type asks: a room, an office, a tenant. In a hostel "12, 14" is two rooms, so two jobs. */
  where: string;
  description: string;
  files: File[];
}

export interface FacilityDraft {
  key: number;
  typeCode: FacilityTypeValue | null;
  facilityId: number | null;
  issues: IssueDraft[];
}

export interface TradeDraft {
  tradeId: number;
  open: boolean;
  facilities: FacilityDraft[];
}

let seq = 0;
const key = () => ++seq;

export const newIssue = (from: Partial<IssueDraft> = {}): IssueDraft =>
  ({ itemId: null, where: '', description: '', files: [], ...from, key: key() });
export const newFacility = (): FacilityDraft => ({ key: key(), typeCode: null, facilityId: null, issues: [newIssue()] });
export const newTrade = (tradeId: number): TradeDraft => ({ tradeId, open: true, facilities: [newFacility()] });

/**
 * The rooms an issue names: "Room 12, 14" is Room 12 and Room 14. A part that
 * is only a number borrows the words before the first part's number.
 */
export function splitRooms(text: string): string[] {
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  const prefix = parts[0]?.match(/^(.*\s)[^\s]*\d[^\s]*$/)?.[1] ?? '';
  return parts.map((p, i) => (i > 0 && prefix && /^\d[\w-]*$/.test(p) ? prefix + p : p));
}

/** The places an issue names: each room in a hostel, the one place anywhere else. */
export function placesIn(issue: IssueDraft, type: FacilityTypeValue | null): string[] {
  if (type && FACILITY_TILES[type].splits) return splitRooms(issue.where);
  return issue.where.trim() ? [issue.where.trim()] : [];
}

/** How many jobs an issue makes: none until its issue is chosen, then one per place, and one while none is named. */
export const jobsIn = (issue: IssueDraft, type: FacilityTypeValue | null) =>
  (issue.itemId == null ? 0 : Math.max(1, placesIn(issue, type).length));

export function tally(trades: TradeDraft[]) {
  const blocks = trades.flatMap((t) => t.facilities);
  return {
    jobs: blocks.reduce((n, f) => n + f.issues.reduce((m, i) => m + jobsIn(i, f.typeCode), 0), 0),
    // A facility counts once it is picked.
    facilities: new Set(blocks.map((f) => f.facilityId).filter((id) => id != null)).size,
  };
}

/** Whether nothing has been filled in: no facility picked, and no issue, place, description or photo. */
export const isBlank = (trades: TradeDraft[]) => trades.every((t) => t.facilities.every((f) =>
  f.facilityId == null && f.issues.every((i) => i.itemId == null && !i.where.trim() && !i.description.trim() && i.files.length === 0)));

/** What still stops the request going, and the field that needs it: a block's facility, an issue's issue or place. */
export interface Gap {
  text: string;
  tradeId: number;
  /** The facility block's key for `facility`, the issue's key otherwise. */
  key: number;
  field: 'facility' | 'issue' | 'where';
}

/** The first gap in the order the request is written; null when nothing stops it. */
export function missing(trades: TradeDraft[]): Gap | null {
  for (const trade of trades) {
    for (const block of trade.facilities) {
      if (block.facilityId == null) return { text: 'Pick a facility for every block.', tradeId: trade.tradeId, key: block.key, field: 'facility' };
      for (const issue of block.issues) {
        if (issue.itemId == null) return { text: 'Pick an issue for every row.', tradeId: trade.tradeId, key: issue.key, field: 'issue' };
        if (placesIn(issue, block.typeCode).length === 0) {
          const where = block.typeCode ? FACILITY_TILES[block.typeCode].where.toLowerCase() : 'place';
          return { text: `Fill in the ${where} for every issue.`, tradeId: trade.tradeId, key: issue.key, field: 'where' };
        }
      }
    }
  }
  return null;
}

/** The card's jobs in order, each with the photos taken for its issue. At Staff Quarters the place is the tenant's name. */
export function toJobs(trades: TradeDraft[]): { job: JobCardJobPayload; files: File[] }[] {
  return trades.flatMap((t) => t.facilities.flatMap((f) => f.issues.flatMap((i) =>
    placesIn(i, f.typeCode).map((place) => ({
      job: { service_item: i.itemId!, description: i.description.trim(), location: { facility: f.facilityId!, detail: place } },
      files: i.files,
    })))));
}
