// A request being written: kinds of work, each with its facilities, each with
// its issues. One issue in several rooms is several jobs.

import type { FacilityTypeValue } from '@/constants/catalogue';
import type { JobCardJobPayload } from '@/types';

export interface IssueDraft {
  key: number;
  itemId: number | null;
  /** Where in the facility; "Room 12, 14" is two rooms, so two jobs. */
  rooms: string;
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
  ({ itemId: null, rooms: '', description: '', files: [], ...from, key: key() });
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

/** How many jobs an issue makes: one per room, and one while no room is named. */
export const jobsIn = (issue: IssueDraft) => Math.max(1, splitRooms(issue.rooms).length);

export function tally(trades: TradeDraft[]) {
  const blocks = trades.flatMap((t) => t.facilities);
  return {
    jobs: blocks.flatMap((f) => f.issues).reduce((n, i) => n + jobsIn(i), 0),
    facilities: new Set(blocks.map((f) => f.facilityId ?? `block-${f.key}`)).size,
  };
}

/** What still stops the request going, in the order it is written; null when nothing does. */
export function missing(trades: TradeDraft[]): string | null {
  if (trades.length === 0) return 'Pick a kind of work.';
  for (const trade of trades) {
    for (const block of trade.facilities) {
      if (block.facilityId == null) return 'Pick a facility for every block.';
      for (const issue of block.issues) {
        if (issue.itemId == null) return 'Pick an issue for every row.';
        if (splitRooms(issue.rooms).length === 0) return 'Say where each issue is: a room or spot.';
      }
    }
  }
  return null;
}

/** The card's jobs in order, each with the photos taken for its issue. */
export function toJobs(trades: TradeDraft[]): { job: JobCardJobPayload; files: File[] }[] {
  return trades.flatMap((t) => t.facilities.flatMap((f) => f.issues.flatMap((i) =>
    splitRooms(i.rooms).map((room) => ({
      job: { service_item: i.itemId!, description: i.description.trim(), location: { facility: f.facilityId!, detail: room } },
      files: i.files,
    })))));
}
