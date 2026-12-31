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

/** "12", "14B" or "3-07": a number with no word saying what it numbers. "2nd" is a word. */
const BARE_NUMBER = /^\d+(-\d+)*-?[A-Za-z]?$/;

/** The rooms in "Room 12, 14": Room 12 and Room 14. A bare number borrows the first room's words. */
function splitRooms(text: string): string[] {
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  const prefix = parts[0]?.match(/^(.*\s)[^\s]*\d[^\s]*$/)?.[1] ?? '';
  return parts.map((p, i) => (i > 0 && prefix && BARE_NUMBER.test(p) ? prefix + p : p));
}

/**
 * The places an issue names: each room in a hostel, the one place anywhere else. A bare number takes the word its
 * facility's places go by, so "12" in a hostel is Room 12 to everyone who reads the job. A tenant is a name, left as written.
 */
export function placesIn(issue: IssueDraft, type: FacilityTypeValue | null): string[] {
  const tile = type ? FACILITY_TILES[type] : null;
  const places = tile?.splits ? splitRooms(issue.where) : [issue.where.trim()].filter(Boolean);
  if (!tile || type === 'residential') return places;
  return places.map((p) => (BARE_NUMBER.test(p) ? `${tile.where} ${p}` : p));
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
  field: 'facility' | 'issue' | 'where' | 'description';
}

/** The first gap in the order the request is written; null when nothing stops it.
 *  `describe` says whether a problem needs a description: an "Other" one does. */
export function missing(trades: TradeDraft[], describe: (itemId: number) => boolean): Gap | null {
  for (const trade of trades) {
    for (const block of trade.facilities) {
      if (block.facilityId == null) return { text: 'Pick a facility for every block.', tradeId: trade.tradeId, key: block.key, field: 'facility' };
      for (const issue of block.issues) {
        if (issue.itemId == null) return { text: 'Pick an issue for every row.', tradeId: trade.tradeId, key: issue.key, field: 'issue' };
        if (placesIn(issue, block.typeCode).length === 0) {
          const where = block.typeCode ? FACILITY_TILES[block.typeCode].where.toLowerCase() : 'place';
          return { text: `Fill in the ${where} for every issue.`, tradeId: trade.tradeId, key: issue.key, field: 'where' };
        }
        if (describe(issue.itemId) && !issue.description.trim()) {
          return { text: 'Say what is wrong where the issue is "Other".', tradeId: trade.tradeId, key: issue.key, field: 'description' };
        }
      }
    }
  }
  return null;
}

/** Moves an issue to another kind of work, at the same facility. */
export function moveIssue(trades: TradeDraft[], from: number, blockKey: number, issue: IssueDraft, to: number): TradeDraft[] {
  const block = trades.find((t) => t.tradeId === from)?.facilities.find((b) => b.key === blockKey);
  if (!block) return trades;
  const left = trades.map((t) => (t.tradeId !== from ? t : {
    ...t,
    facilities: t.facilities.map((b) => (b.key !== blockKey ? b : {
      ...b, issues: b.issues.length > 1 ? b.issues.filter((i) => i.key !== issue.key) : [newIssue()],
    })),
  }));
  const target = left.find((t) => t.tradeId === to);
  const moved = { ...issue, key: key() };
  if (!target) {
    return [...left, { tradeId: to, open: true, facilities: [{ key: key(), typeCode: block.typeCode, facilityId: block.facilityId, issues: [moved] }] }];
  }
  const same = target.facilities.find((b) => b.facilityId === block.facilityId)
    ?? target.facilities.find((b) => b.facilityId == null && b.issues.every((i) => i.itemId == null));
  return left.map((t) => (t.tradeId !== to ? t : {
    ...t,
    open: true,
    facilities: same
      ? t.facilities.map((b) => (b.key !== same.key ? b : {
        ...b, facilityId: block.facilityId, typeCode: block.typeCode,
        issues: [...b.issues.filter((i) => i.itemId != null || i.where.trim() || i.description.trim()), moved],
      }))
      : [...t.facilities, { key: key(), typeCode: block.typeCode, facilityId: block.facilityId, issues: [moved] }],
  }));
}

/** The card's jobs in order, each with the photos taken for its issue. At Staff Quarters the place is the tenant's name. */
export function toJobs(trades: TradeDraft[]): { job: JobCardJobPayload; files: File[] }[] {
  return trades.flatMap((t) => t.facilities.flatMap((f) => f.issues.flatMap((i) =>
    placesIn(i, f.typeCode).map((place) => ({
      job: { service_item: i.itemId!, description: i.description.trim(), location: { facility: f.facilityId!, detail: place } },
      files: i.files,
    })))));
}
